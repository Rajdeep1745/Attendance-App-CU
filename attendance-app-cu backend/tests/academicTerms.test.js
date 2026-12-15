const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");

test(
  "academic term boundaries and existing-batch imports",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL);
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    assert.notEqual(
      url.port || "5432",
      "5432",
      "Use a disposable local database",
    );
    const database = `terms_${randomUUID().replaceAll("-", "")}`;
    const setup = new Client({ connectionString: url.toString() });
    await setup.connect();
    await setup.query(`CREATE DATABASE "${database}"`);
    Object.assign(process.env, {
      DB_HOST: url.hostname,
      DB_PORT: url.port,
      DB_NAME: database,
      DB_USER: decodeURIComponent(url.username),
      DB_PASSWORD: decodeURIComponent(url.password),
      JWT_SECRET: "term-test-secret",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_PASSWORD: "test-only",
    });
    const db = require("../config/db");
    let server;
    try {
      await db.query(
        fs.readFileSync(path.join(__dirname, "../db/schema.sql"), "utf8"),
      );
      const express = require("express");
      const jwt = require("jsonwebtoken");
      const app = express();
      app.use(express.json());
      app.use("/admin", require("../routes/adminRoutes"));
      app.use("/attendance", require("../routes/attendanceRoutes"));
      app.use("/subject", require("../routes/subjectRoutes"));
      app.use("/users", require("../routes/usersRoutes"));
      app.use((error, _req, res, _next) =>
        res
          .status(error.statusCode || (error.code === "23514" ? 400 : 500))
          .json({ error: error.message }),
      );
      server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      });
      const request = async (
        route,
        { method = "GET", body, role = "admin", id = "admin" } = {},
      ) => {
        const response = await fetch(
          `http://127.0.0.1:${server.address().port}${route}`,
          {
            method,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${jwt.sign({ id, role }, process.env.JWT_SECRET)}`,
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
          },
        );
        return { status: response.status, data: await response.json() };
      };
      await db.query(
        "INSERT INTO academic_programmes(program,semester_count) VALUES ('CSE',8)",
      );
      const teacher = randomUUID();
      await db.query(
        "INSERT INTO users(id,name,email,institution,role) VALUES ($1,'Teacher','teacher@example.test','College','teacher')",
        [teacher],
      );
      await db.query("INSERT INTO teachers(teacher_id) VALUES ($1)", [teacher]);
      for (const semester of [2, 3, 8]) {
        await db.query(
          "INSERT INTO subjects(subject_id,name,program,semester,teacher_id) VALUES ($1,$1,'CSE',$2,$3)",
          [`CS${semester}`, semester, teacher],
        );
      }
      await db.query(
        "INSERT INTO subjects(subject_id,name,program,semester,teacher_id) VALUES ('CS2B','Second subject','CSE',2,$1)",
        [teacher],
      );
      const studentRow = (email) => ({
        name: "Student",
        email,
        roll_no: email,
        program: "CSE",
        semester: 2,
      });
      let batch, student;

      await t.test(
        "initial setup requires a valid month and batch creation follows even parity",
        async () => {
          const missing = await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "even", academic_year: 2026 },
          });
          assert.equal(missing.status, 400);
          const malformed = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "even",
              academic_year: 2026,
              start_month: "2027-13",
            },
          });
          assert.equal(malformed.status, 400);
          const first = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "even",
              academic_year: 2026,
              start_month: "2027-01",
              revision: 0,
            },
          });
          assert.equal(first.status, 200);
          const created = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "CSE",
              start_year: 2026,
              students: [studentRow("first@example.test")],
            },
          });
          assert.equal(created.status, 201);
          batch = created.data.batch;
          student = (await db.query("SELECT student_id FROM students")).rows[0]
            .student_id;
          assert.equal(
            (
              await db.query(
                "SELECT semester FROM students WHERE student_id=$1",
                [student],
              )
            ).rows[0].semester,
            2,
          );
        },
      );

      await t.test(
        "student imports require an existing matching batch and can add to it",
        async () => {
          for (const row of [
            studentRow("missing@example.test"),
            {
              ...studentRow("unknown@example.test"),
              batch_name: "CSE 2099-03",
            },
            {
              ...studentRow("wrong@example.test"),
              batch_name: batch.name,
              semester: 4,
            },
          ]) {
            const result = await request("/admin/students/import", {
              method: "POST",
              body: { students: [row] },
            });
            assert.equal(result.data.summary.failed, 1);
          }
          assert.equal(
            (await db.query("SELECT COUNT(*)::int AS n FROM academic_batches"))
              .rows[0].n,
            1,
          );
          const result = await request("/admin/students/import", {
            method: "POST",
            body: {
              students: [
                {
                  ...studentRow("second@example.test"),
                  batch_name: batch.name,
                },
              ],
            },
          });
          assert.equal(result.data.summary.created, 1);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM students WHERE batch_id=$1",
                [batch.id],
              )
            ).rows[0].n,
            2,
          );
        },
      );

      const { saveAttendance } = require("../services/attendanceService");
      const records = async () =>
        (
          await db.query(
            "SELECT student_id FROM students WHERE batch_id=$1 ORDER BY student_id",
            [batch.id],
          )
        ).rows.map((row) => ({ ...row, present: true }));
      await t.test(
        "all subjects reject dates before the boundary, including direct database writes",
        async () => {
          for (const subjectId of ["CS2", "CS2B"]) {
            await assert.rejects(
              saveAttendance({
                subjectId,
                teacherId: teacher,
                date: "2026-12-31",
                records: await records(),
                complete: true,
              }),
              /start month/,
            );
          }
          const policy = await request("/attendance/CS2/rules", {
            role: "teacher",
            id: teacher,
          });
          assert.deepEqual(policy.data, {
            revision: 1,
            start_date: "2027-01-01",
          });
          for (const [method, path, field] of [
            ["POST", "mark", "attendance"],
            ["PATCH", "override", "overrides"],
          ]) {
            const rejected = await request(`/attendance/CS2/${path}`, {
              method,
              role: "teacher",
              id: teacher,
              body: {
                date: "2026-12-31",
                [field]: await records(),
                termRevision: 1,
              },
            });
            assert.equal(rejected.status, 400);
            assert.match(rejected.data.error, /start month/);
          }
          const staleDraft = await request("/attendance/CS2/mark", {
            method: "POST",
            role: "teacher",
            id: teacher,
            body: {
              date: "2027-01-01",
              attendance: await records(),
              termRevision: 0,
            },
          });
          assert.equal(staleDraft.status, 409);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances",
              )
            ).rows[0].n,
            0,
          );
          await assert.rejects(
            db.query(
              "INSERT INTO student_attendances(student_id,subject_id,date,present) VALUES ($1,'CS2','2026-12-31',true)",
              [student],
            ),
            /start month/,
          );
          await saveAttendance({
            subjectId: "CS2",
            teacherId: teacher,
            date: "2027-01-01",
            records: await records(),
            complete: true,
          });
          assert.equal(
            (
              await request("/attendance/CS2/stats", {
                role: "teacher",
                id: teacher,
              })
            ).data.totalClasses,
            1,
          );
          assert.equal(
            (
              await request("/subject/CS2/reports", {
                role: "student",
                id: student,
              })
            ).data.totalClasses,
            1,
          );
        },
      );

      await t.test(
        "editing the boundary filters existing totals, daily attendance and student caches",
        async () => {
          const result = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "even",
              academic_year: 2026,
              start_month: "2027-02",
              revision: 1,
            },
          });
          assert.equal(result.status, 200);
          assert.equal(
            (
              await request("/attendance/CS2/stats", {
                role: "teacher",
                id: teacher,
              })
            ).data.totalClasses,
            0,
          );
          assert.equal(
            (
              await request("/subject/CS2/reports", {
                role: "student",
                id: student,
              })
            ).data.totalClasses,
            0,
          );
          const daily = await request("/attendance/student?date=2027-01-01", {
            role: "student",
            id: student,
          });
          assert.ok(daily.data.every((row) => row.status === "No Class"));
          assert.equal(
            Number(
              (
                await db.query(
                  "SELECT attendance_percentage FROM students WHERE student_id=$1",
                  [student],
                )
              ).rows[0].attendance_percentage,
            ),
            0,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances",
              )
            ).rows[0].n,
            2,
          );
          await saveAttendance({
            subjectId: "CS2",
            teacherId: teacher,
            date: "2027-02-01",
            records: await records(),
            complete: true,
          });
        },
      );

      await t.test(
        "start months are editable before upgrading while attendance stays paused",
        async () => {
          // Leave another cohort in the outgoing term to exercise partial upgrades.
          const retained = randomUUID();
          await db.query(
            "INSERT INTO users(id,name,email,institution,role) VALUES ($1,'Retained Cohort','retained@example.test','College','student')",
            [retained],
          );
          await db.query(
            "INSERT INTO academic_batches(program,start_year,end_year,name) VALUES ('CSE',2025,2029,'pending')",
          );
          await db.query(
            "INSERT INTO students(student_id,program,semester,batch_id) SELECT $1,'CSE',2,id FROM academic_batches WHERE start_year=2025",
            [retained],
          );
          await db.query(
            "INSERT INTO student_attendances(student_id,subject_id,date,present) VALUES ($1,'CS2','2027-02-01',false)",
            [retained],
          );
          const cycle = await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "odd", academic_year: 2027, revision: 1 },
          });
          assert.equal(cycle.status, 200);
          assert.equal(cycle.data.start_month, null);
          const premature = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "odd",
              academic_year: 2027,
              revision: 2,
              start_month: "2027-07",
            },
          });
          assert.equal(premature.status, 200);
          assert.equal(premature.data.start_month, "2027-07");
          assert.equal(premature.data.requires_upgrade, true);
          const pausedRules = await request("/attendance/CS3/rules", {
            role: "teacher",
            id: teacher,
          });
          assert.equal(pausedRules.data.start_date, null);
          await assert.rejects(
            saveAttendance({
              subjectId: "CS3",
              teacherId: teacher,
              date: "2027-07-01",
              records: await records(),
              complete: true,
            }),
            /Upgrade students/,
          );
          await assert.rejects(
            db.query(
              "INSERT INTO student_attendances(student_id,subject_id,date,present) VALUES ($1,'CS2','2027-07-01',true)",
              [retained],
            ),
            /Upgrade students/,
          );
          const upgraded = await request("/admin/upgrade", {
            method: "POST",
            body: { batchId: batch.id, revision: 2 },
          });
          assert.deepEqual(upgraded.data, { upgraded: 2, passed: 0 });
          assert.equal(
            (await request("/admin/progression")).data.settings.start_month,
            "2027-07",
          );
          assert.equal(
            (
              await request("/users/me/history", {
                role: "student",
                id: student,
              })
            ).data.history.length,
            0,
          );
          const stale = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "odd",
              academic_year: 2027,
              start_month: "2027-07",
              revision: 1,
            },
          });
          assert.equal(stale.status, 409);
          const saved = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "odd",
              academic_year: 2027,
              start_month: "2027-07",
              revision: 2,
            },
          });
          assert.equal(saved.status, 200);
          await assert.rejects(
            saveAttendance({
              subjectId: "CS3",
              teacherId: teacher,
              date: "2027-06-30",
              records: await records(),
              complete: true,
            }),
            /start month/,
          );
          await saveAttendance({
            subjectId: "CS3",
            teacherId: teacher,
            date: "2027-07-01",
            records: await records(),
            complete: true,
          });
          assert.deepEqual(
            (
              await db.query(
                "SELECT revision, TO_CHAR(start_month,'YYYY-MM') AS month FROM academic_terms WHERE revision>0 ORDER BY revision",
              )
            ).rows,
            [
              { revision: 1, month: "2027-02" },
              { revision: 2, month: "2027-07" },
            ],
          );
          assert.equal(
            (
              await db.query(
                "SELECT total_classes FROM attendance_archives WHERE student_id=$1 AND subject_id='CS2'",
                [student],
              )
            ).rows[0].total_classes,
            1,
          );
        },
      );
      await t.test(
        "the current start month can move earlier or later without changing cycles or historical boundaries",
        async () => {
          const snapshot = async () =>
            (
              await db.query(
                "SELECT student_id,semester,status,term_revision,last_upgrade_revision FROM students ORDER BY student_id",
              )
            ).rows;
          const before = await snapshot();
          const history = (
            await db.query("SELECT * FROM student_attendances ORDER BY id")
          ).rows;
          for (const month of ["2026-12", "2027-02", "2027-08", "2027-07"]) {
            const result = await request("/admin/progression", {
              method: "PATCH",
              body: {
                parity: "odd",
                academic_year: 2027,
                revision: 2,
                start_month: month,
              },
            });
            assert.equal(result.status, 200);
            assert.equal(result.data.start_month, month);
            assert.equal(result.data.revision, 2);
            assert.equal(result.data.requires_upgrade, false);
            const policy = await request("/attendance/CS3/rules", {
              role: "teacher",
              id: teacher,
            });
            assert.equal(policy.data.start_date, `${month}-01`);
            await assert.rejects(
              saveAttendance({
                subjectId: "CS3",
                teacherId: teacher,
                date: "2026-11-30",
                records: await records(),
                complete: true,
              }),
              /start month/,
            );
          }
          assert.deepEqual(await snapshot(), before);
          assert.deepEqual(
            (await db.query("SELECT * FROM student_attendances ORDER BY id"))
              .rows,
            history,
          );
          assert.equal(
            (
              await db.query(
                "SELECT start_month::text AS month FROM academic_terms WHERE revision=1",
              )
            ).rows[0].month,
            "2027-02-01",
          );
          assert.equal(
            (await db.query("SELECT COUNT(*)::int AS n FROM academic_terms"))
              .rows[0].n,
            3,
          );
        },
      );
      await t.test(
        "a later even cycle excludes the retained cohort from rosters and subject totals",
        async () => {
          const selected = await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "even",
              academic_year: 2027,
              revision: 2,
              start_month: "2028-01",
            },
          });
          assert.equal(selected.status, 200);
          assert.equal(selected.data.start_month, "2028-01");
          assert.equal(selected.data.requires_upgrade, true);
          const progression = await request("/admin/upgrade", {
            method: "POST",
            body: { batchId: batch.id, revision: 3 },
          });
          assert.equal(progression.status, 200);
          await request("/admin/progression", {
            method: "PATCH",
            body: {
              parity: "even",
              academic_year: 2027,
              revision: 3,
              start_month: "2028-01",
            },
          });
          const newBatch = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "CSE",
              start_year: 2027,
              students: [studentRow("next-year@example.test")],
            },
          });
          assert.equal(newBatch.status, 201);
          const newcomer = (
            await db.query(
              "SELECT student_id FROM students WHERE batch_id=$1",
              [newBatch.data.batch.id],
            )
          ).rows[0].student_id;
          assert.equal(
            (
              await request("/attendance/CS2/stats", {
                role: "teacher",
                id: teacher,
              })
            ).data.totalClasses,
            0,
          );
          const roster = await request(
            "/attendance/CS2/daily?date=2027-02-01",
            { role: "teacher", id: teacher },
          );
          assert.deepEqual(
            roster.data.map((row) => row.studentId),
            [newcomer],
          );
          assert.equal(
            (await request("/subject/CS2", { role: "teacher", id: teacher }))
              .data.total_students,
            1,
          );
          const edited = await request("/admin/subjects/CS2", {
            method: "PATCH",
            body: { name: "Updated subject", program: "CSE", semester: 2 },
          });
          assert.equal(edited.status, 200);
          assert.equal(edited.data.subject.total_students, 1);
          await assert.rejects(
            saveAttendance({
              subjectId: "CS2",
              teacherId: teacher,
              date: "2027-02-01",
              records: [{ student_id: newcomer, present: true }],
              complete: true,
            }),
            /start month/,
          );
          await saveAttendance({
            subjectId: "CS2",
            teacherId: teacher,
            date: "2028-01-01",
            records: [{ student_id: newcomer, present: true }],
            complete: true,
          });
          const stats = (
            await request("/attendance/CS2/stats", {
              role: "teacher",
              id: teacher,
            })
          ).data;
          assert.equal(stats.totalClasses, 1);
          assert.equal(Number(stats.avgAttendance), 100);
        },
      );

      await t.test(
        "graduation keeps boundary-filtered summaries and deletes dated records",
        async () => {
          await request("/admin/upgrade", {
            method: "POST",
            body: { batchId: batch.id, revision: 3 },
          });
          for (const [revision, parity, year, month] of [
            [4, "odd", 2028, "2028-07"],
            [5, "even", 2028, "2029-01"],
            [6, "odd", 2029, "2029-07"],
            [7, "even", 2029, "2030-01"],
            [8, "odd", 2030, "2030-07"],
          ]) {
            const cycle = await request("/admin/progression", {
              method: "PATCH",
              body: { parity, academic_year: year, revision: revision - 1 },
            });
            assert.equal(cycle.status, 200);
            const result = await request("/admin/upgrade", {
              method: "POST",
              body: { batchId: batch.id, revision },
            });
            assert.equal(result.status, 200);
            const monthResult = await request("/admin/progression", {
              method: "PATCH",
              body: {
                parity,
                academic_year: year,
                revision,
                start_month: month,
              },
            });
            assert.equal(monthResult.status, 200);
          }
          const history = await request("/users/me/history", {
            role: "student",
            id: student,
          });
          assert.equal(history.data.status, "passed");
          assert.equal(
            history.data.history.find((row) => row.subject_id === "CS2")
              .total_classes,
            1,
          );
          assert.equal(
            history.data.history.find((row) => row.subject_id === "CS3")
              .total_classes,
            1,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE student_id=$1",
                [student],
              )
            ).rows[0].n,
            0,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM enrollments WHERE student_id=$1",
                [student],
              )
            ).rows[0].n,
            0,
          );
        },
      );
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.pool.end();
      await setup.query(`DROP DATABASE "${database}" WITH (FORCE)`);
      await setup.end();
    }
  },
);
