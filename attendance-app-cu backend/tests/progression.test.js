const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");

// Run only against an explicitly supplied disposable local PostgreSQL instance.
test(
  "academic progression and assistant access",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL);
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    assert.notEqual(
      url.port || "5432",
      "5432",
      "Use a disposable instance on a separate port",
    );
    const database = `progression_${randomUUID().replaceAll("-", "")}`;
    const setup = new Client({ connectionString: url.toString() });
    await setup.connect();
    await setup.query(`CREATE DATABASE "${database}"`);
    Object.assign(process.env, {
      DB_HOST: url.hostname,
      DB_PORT: url.port,
      DB_NAME: database,
      DB_USER: decodeURIComponent(url.username),
      DB_PASSWORD: decodeURIComponent(url.password),
      JWT_SECRET: "progression-test-secret",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_PASSWORD: "test-only",
    });
    const db = require("../config/db");
    const migrationRole = `${database}_app`;
    let migrationRoleCreated = false;
    let server;
    try {
      await db.query(
        fs.readFileSync(
          path.join(__dirname, "fixtures/schema-013.sql"),
          "utf8",
        ),
      );
      // Reproduce existing installations: the app owns its tables, while the
      // original enrollment functions are still owned by the DB administrator.
      await setup.query(`CREATE ROLE "${migrationRole}" NOLOGIN`);
      migrationRoleCreated = true;
      await db.query(
        `GRANT USAGE, CREATE ON SCHEMA public TO "${migrationRole}"`,
      );
      const tables = await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      );
      for (const { tablename } of tables.rows) {
        await db.query(
          `ALTER TABLE public."${tablename.replaceAll('"', '""')}" OWNER TO "${migrationRole}"`,
        );
      }
      const migrationClient = await db.pool.connect();
      try {
        await migrationClient.query(`SET ROLE "${migrationRole}"`);
        await require("../scripts/migrations")(migrationClient);
      } finally {
        await migrationClient.query("RESET ROLE");
        migrationClient.release();
      }
      await t.test(
        "migration succeeds without owning the legacy enrollment functions",
        async () => {
          const owners =
            await db.query(`SELECT proname, pg_get_userbyid(proowner) AS owner
          FROM pg_proc WHERE proname IN ('sync_current_student_enrollments', 'sync_term_student_enrollments', 'sync_term_subject_enrollments')`);
          assert.notEqual(
            owners.rows.find(
              (row) => row.proname === "sync_current_student_enrollments",
            ).owner,
            migrationRole,
          );
          assert.equal(
            owners.rows.find(
              (row) => row.proname === "sync_term_student_enrollments",
            ).owner,
            migrationRole,
          );
          assert.equal(
            owners.rows.find(
              (row) => row.proname === "sync_term_subject_enrollments",
            ).owner,
            migrationRole,
          );
        },
      );
      const express = require("express");
      const jwt = require("jsonwebtoken");
      const app = express();
      app.use(express.json());
      app.use("/admin", require("../routes/adminRoutes"));
      app.use("/subject", require("../routes/subjectRoutes"));
      app.use("/students", require("../routes/studentRoutes"));
      app.use("/attendance", require("../routes/attendanceRoutes"));
      app.use("/users", require("../routes/usersRoutes"));
      app.use((_req, res) =>
        res.status(404).json({ error: "API route not found" }),
      );
      app.use((error, _req, res, _next) =>
        res.status(error.statusCode || 500).json({ error: error.message }),
      );
      server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      });
      const teacher = randomUUID(),
        assistant = randomUUID(),
        stranger = randomUUID();
      const student = randomUUID(),
        finalStudent = randomUUID(),
        otherStudent = randomUUID();
      let batch, otherBatch;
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
        "INSERT INTO academic_programmes(program,semester_count) VALUES ('BCA',4)",
      );
      await db.query(
        "UPDATE academic_terms SET start_month='2026-01-01' WHERE revision=0",
      );
      for (const id of [
        teacher,
        assistant,
        stranger,
        student,
        finalStudent,
        otherStudent,
      ]) {
        const role = [teacher, assistant, stranger].includes(id)
          ? "teacher"
          : "student";
        await db.query(
          "INSERT INTO users(id,name,email,institution,role) VALUES ($1,$2,$3,$4,$5)",
          [id, role, `${id}@example.test`, "Test college", role],
        );
        if (role === "teacher")
          await db.query("INSERT INTO teachers(teacher_id) VALUES ($1)", [id]);
      }
      for (let semester = 1; semester <= 4; semester++) {
        await db.query(
          "INSERT INTO subjects(subject_id,name,program,semester,teacher_id) VALUES ($1,$2,'BCA',$3,$4)",
          [`s${semester}`, `Subject ${semester}`, semester, teacher],
        );
      }
      const ensureBatch = async (program, startYear) =>
        (
          await db.query(
            `INSERT INTO academic_batches(program,start_year,end_year,name) VALUES ($1,$2,$2+1,'pending')
         ON CONFLICT (program,start_year) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
            [program, startYear],
          )
        ).rows[0].id;
      for (const [id, semester, year] of [
        [student, 1, 2025],
        [finalStudent, 4, 2025],
        [otherStudent, 1, 2026],
      ]) {
        await db.query(
          "INSERT INTO students(student_id,program,semester,batch_id) VALUES ($1,'BCA',$2,$3)",
          [id, semester, await ensureBatch("BCA", year - 1)],
        );
      }
      batch = (
        await db.query("SELECT batch_id FROM students WHERE student_id=$1", [
          student,
        ])
      ).rows[0].batch_id;
      otherBatch = (
        await db.query("SELECT batch_id FROM students WHERE student_id=$1", [
          otherStudent,
        ])
      ).rows[0].batch_id;
      const { saveAttendance } = require("../services/attendanceService");
      await t.test(
        "the temporary year column is removed from schema and student exports",
        async () => {
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='third_semester_year'",
              )
            ).rowCount,
            0,
          );
          const exported = await request("/admin/students/export");
          assert.equal(exported.status, 200);
          assert.ok(exported.data.students.length > 0);
          assert.equal(
            fs
              .readFileSync(
                path.join(
                  __dirname,
                  "../../public/student_import_template.csv",
                ),
                "utf8",
              )
              .trim(),
            "name,email,roll_no,program,semester,batch_name",
          );
          assert.equal(
            exported.data.students.some((row) =>
              Object.hasOwn(row, "third_semester_year"),
            ),
            false,
          );
        },
      );
      await t.test(
        "only admins manage progression and batch creation requires a student list",
        async () => {
          assert.equal(
            (
              await request("/admin/progression", {
                role: "student",
                id: student,
              })
            ).status,
            403,
          );
          assert.equal(
            (
              await request("/admin/batches", {
                method: "POST",
                body: { name: "2028-24", program: "BCA" },
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await request("/admin/upgrade", {
                method: "POST",
                body: { revision: 0 },
              })
            ).status,
            409,
          );
        },
      );
      await t.test(
        "assistants can list and record assigned subjects; strangers cannot",
        async () => {
          assert.equal(
            (
              await request("/admin/subjects/s1/assistant", {
                method: "PATCH",
                body: { assistantId: assistant },
              })
            ).status,
            200,
          );
          const subjects = await request("/subject/teacher", {
            role: "teacher",
            id: assistant,
          });
          assert.deepEqual(
            subjects.data.map((s) => s.subject_id),
            ["s1"],
          );
          await assert.rejects(
            saveAttendance({
              subjectId: "s1",
              teacherId: stranger,
              date: "2026-12-01",
              records: [{ student_id: student, present: true }],
              complete: false,
            }),
          );
          await saveAttendance({
            subjectId: "s1",
            teacherId: assistant,
            date: "2026-12-01",
            records: [
              { student_id: student, present: true },
              { student_id: otherStudent, present: false },
            ],
            complete: true,
          });
          await saveAttendance({
            subjectId: "s1",
            teacherId: assistant,
            date: "2026-12-02",
            records: [
              { student_id: student, present: false },
              { student_id: otherStudent, present: true },
            ],
            complete: true,
          });
        },
      );
      await t.test(
        "primary teachers and assistants share roster, reports, calendar and threshold access",
        async () => {
          for (const route of [
            "/students/s1",
            "/subject/s1",
            "/attendance/s1/graph",
            "/attendance/s1/stats",
            "/attendance/s1/daily?date=2026-12-01",
            "/attendance/s1/frequent-absentees",
          ]) {
            const primary = await request(route, {
              role: "teacher",
              id: teacher,
            });
            const assisting = await request(route, {
              role: "teacher",
              id: assistant,
            });
            assert.equal(primary.status, 200, route);
            assert.equal(assisting.status, 200, route);
            assert.deepEqual(assisting.data, primary.data, route);
            assert.equal(
              (await request(route, { role: "teacher", id: stranger })).status,
              403,
              route,
            );
          }
          const dates = (
            await request("/attendance/s1/graph", {
              role: "teacher",
              id: assistant,
            })
          ).data;
          assert.deepEqual(
            dates.map((row) => row.date),
            ["2026-12-01", "2026-12-02"],
          );
          await saveAttendance({
            subjectId: "s1",
            teacherId: assistant,
            date: "2026-12-02",
            records: [
              { student_id: student, present: false },
              { student_id: otherStudent, present: false },
            ],
            complete: true,
          });
          const zeroDay = (
            await request("/attendance/s1/graph", {
              role: "teacher",
              id: assistant,
            })
          ).data.find((row) => row.date === "2026-12-02");
          assert.ok(zeroDay);
          assert.equal(Number(zeroDay.attendance_percentage), 0);
          await saveAttendance({
            subjectId: "s1",
            teacherId: assistant,
            date: "2026-12-02",
            records: [
              { student_id: student, present: false },
              { student_id: otherStudent, present: true },
            ],
            complete: true,
          });
          assert.equal(
            (
              await request("/subject/s1/threshold", {
                method: "PATCH",
                role: "teacher",
                id: assistant,
                body: { threshold: 76 },
              })
            ).status,
            200,
          );
          assert.equal(
            (
              await request("/subject/s1/threshold", {
                method: "PATCH",
                role: "teacher",
                id: teacher,
                body: { threshold: 75 },
              })
            ).status,
            200,
          );
        },
      );
      await t.test(
        "teachers can record and edit past-date class attendance without duplicate rows",
        async () => {
          const date = "2026-12-01";
          const saved = await request("/attendance/s1/mark", {
            method: "POST",
            role: "teacher",
            id: assistant,
            body: {
              date,
              attendance: [
                { student_id: student, present: false },
                { student_id: otherStudent, present: true },
              ],
            },
          });
          assert.equal(saved.status, 200);
          const edited = await request("/attendance/s1/override", {
            method: "PATCH",
            role: "teacher",
            id: assistant,
            body: {
              date,
              overrides: [
                { student_id: student, present: true },
                { student_id: otherStudent, present: false },
              ],
            },
          });
          assert.equal(edited.status, 200);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE subject_id='s1' AND date=$1",
                [date],
              )
            ).rows[0].n,
            2,
          );
          assert.equal(
            (
              await db.query(
                "SELECT present FROM student_attendances WHERE student_id=$1 AND date=$2",
                [student, date],
              )
            ).rows[0].present,
            true,
          );
        },
      );
      await t.test(
        "selecting parity filters teacher subjects and rejects stale upgrades",
        async () => {
          const result = await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "even", start_month: "2026-01" },
          });
          assert.equal(result.data.revision, 1);
          assert.deepEqual(
            (
              await request("/subject/teacher", {
                role: "teacher",
                id: teacher,
              })
            ).data.map((s) => s.semester),
            [2, 4],
          );
          assert.equal(
            (await request("/subject/s1", { role: "teacher", id: assistant }))
              .status,
            403,
          );
          assert.equal(
            (
              await request("/admin/upgrade", {
                method: "POST",
                body: { revision: 0, batchId: batch },
              })
            ).status,
            409,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances",
              )
            ).rows[0].n,
            4,
          );
        },
      );
      await t.test(
        "one batch advances atomically and preserves subject totals",
        async () => {
          const preview = (
            await request("/admin/progression")
          ).data.batches.find((item) => item.id === batch);
          assert.deepEqual(preview.semester_changes, [
            { from_semester: 1, to_semester: 2, students: 1 },
          ]);
          const result = await request("/admin/upgrade", {
            method: "POST",
            body: { revision: 1, batchId: batch },
          });
          assert.equal(result.status, 200);
          assert.deepEqual(result.data, { upgraded: 1, passed: 0 });
          const archived = (
            await db.query(
              "SELECT * FROM attendance_archives WHERE student_id=$1",
              [student],
            )
          ).rows;
          assert.equal(archived[0].total_classes, 2);
          assert.equal(archived[0].attended_classes, 1);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE student_id=$1",
                [student],
              )
            ).rows[0].n,
            2,
          );
          assert.equal(
            (
              await db.query(
                "SELECT semester FROM students WHERE student_id=$1",
                [otherStudent],
              )
            ).rows[0].semester,
            1,
          );
          assert.equal(
            (
              await db.query(
                "SELECT subject_id FROM enrollments WHERE student_id=$1",
                [student],
              )
            ).rows[0].subject_id,
            "s2",
          );
          assert.deepEqual(
            (
              await request("/admin/upgrade", {
                method: "POST",
                body: { revision: 1, batchId: batch },
              })
            ).data,
            { upgraded: 0, passed: 0 },
          );
          assert.deepEqual(
            (
              await request("/users/me/history", {
                role: "student",
                id: student,
              })
            ).data.history,
            [],
          );
        },
      );
      await t.test(
        "final semester becomes passed with history and no active enrollments",
        async () => {
          await saveAttendance({
            subjectId: "s4",
            teacherId: teacher,
            date: "2026-12-03",
            records: [{ student_id: finalStudent, present: true }],
            complete: true,
          });
          await saveAttendance({
            subjectId: "s2",
            teacherId: teacher,
            date: "2026-12-04",
            records: [{ student_id: student, present: true }],
            complete: true,
          });
          assert.equal(
            Number(
              (
                await db.query(
                  "SELECT attendance_percentage FROM students WHERE student_id=$1",
                  [student],
                )
              ).rows[0].attendance_percentage,
            ),
            100,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE student_id=$1",
                [student],
              )
            ).rows[0].n,
            3,
          );
          await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "odd" },
          });
          const preview = (
            await request("/admin/progression")
          ).data.batches.find((item) => item.id === batch);
          assert.deepEqual(preview.semester_changes, [
            { from_semester: 2, to_semester: 3, students: 1 },
            { from_semester: 4, to_semester: null, students: 1 },
          ]);
          const result = await request("/admin/upgrade", {
            method: "POST",
            body: { revision: 2 },
          });
          assert.deepEqual(result.data, { upgraded: 1, passed: 1 });
          const history = await request("/users/me/history", {
            role: "student",
            id: finalStudent,
          });
          assert.equal(history.data.status, "passed");
          assert.equal(history.data.history[0].semester, 4);
          assert.equal(history.data.history[0].attended_classes, 1);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM enrollments WHERE student_id=$1",
                [finalStudent],
              )
            ).rows[0].n,
            0,
          );
          await db.query(
            "UPDATE subjects SET name='Renamed' WHERE subject_id='s4'",
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM enrollments WHERE student_id=$1",
                [finalStudent],
              )
            ).rows[0].n,
            0,
          );
        },
      );
      await t.test(
        "archive conflicts roll back deletion and semester changes",
        async () => {
          await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "even" },
          });
          await db.query(
            "INSERT INTO attendance_archives(student_id,program,semester,subject_id,subject_name,total_classes,attended_classes) VALUES ($1,'BCA',1,'s1','Existing backup',2,1)",
            [otherStudent],
          );
          const response = await request("/admin/upgrade", {
            method: "POST",
            body: { revision: 3, batchId: otherBatch },
          });
          assert.equal(response.status, 500);
          assert.equal(
            (
              await db.query(
                "SELECT semester FROM students WHERE student_id=$1",
                [otherStudent],
              )
            ).rows[0].semester,
            1,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE student_id=$1",
                [otherStudent],
              )
            ).rows[0].n,
            2,
          );
        },
      );
      await t.test(
        "completed students retain all semester totals and cannot enroll again",
        async () => {
          await request("/admin/upgrade", {
            method: "POST",
            body: { revision: 3, batchId: batch },
          });
          await request("/admin/progression", {
            method: "PATCH",
            body: { parity: "odd" },
          });
          await request("/admin/upgrade", {
            method: "POST",
            body: { revision: 4, batchId: batch },
          });
          const result = await request("/users/me/history", {
            role: "student",
            id: student,
          });
          assert.equal(result.data.status, "passed");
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
            result.data.history.find((row) => row.semester === 2).total_classes,
            1,
          );
          assert.deepEqual(
            result.data.history.map((row) => row.semester),
            [1, 2, 3, 4],
          );
          assert.equal(result.data.history[0].total_classes, 2);
          assert.equal(
            (
              await request("/admin/subjects/s4/students", {
                method: "POST",
                body: { studentId: student },
              })
            ).status,
            400,
          );
          await assert.rejects(
            db.query(
              "INSERT INTO enrollments(student_id,subject_id) VALUES ($1,'s4')",
              [student],
            ),
            { code: "23514" },
          );
        },
      );
      await t.test(
        "multiple teaching assistants receive access and removal revokes it",
        async () => {
          const team = await request("/admin/subjects/s3/teacher", {
            method: "PATCH",
            body: { teacherId: teacher, assistantIds: [assistant, stranger] },
          });
          assert.equal(team.status, 200);
          assert.equal(team.data.subject.teaching_assistants.length, 2);
          for (const id of [assistant, stranger])
            assert.equal(
              (await request("/subject/s3", { role: "teacher", id })).status,
              200,
            );
          const duplicate = await request("/admin/subjects/s3/teacher", {
            method: "PATCH",
            body: { teacherId: teacher, assistantIds: [assistant, assistant] },
          });
          assert.equal(duplicate.status, 400);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM subject_teaching_assistants WHERE subject_id='s3'",
              )
            ).rows[0].n,
            2,
          );
          assert.equal(
            (
              await request("/admin/subjects/s3/teacher", {
                method: "PATCH",
                body: { teacherId: teacher, assistantIds: [teacher] },
              })
            ).status,
            400,
          );
          await request("/admin/subjects/s3/teacher", {
            method: "PATCH",
            body: { teacherId: teacher, assistantIds: [assistant] },
          });
          assert.equal(
            (await request("/subject/s3", { role: "teacher", id: stranger }))
              .status,
            403,
          );
        },
      );
      await t.test(
        "B.Tech students require an existing batch and preserve its membership",
        async () => {
          await db.query(
            "INSERT INTO academic_programmes(program,semester_count) VALUES ('B.Tech',8)",
          );
          await db.query("UPDATE academic_settings SET academic_year=2026");
          const id = randomUUID();
          await db.query(
            "INSERT INTO users(id,name,email,institution,role) VALUES ($1,'Cohort Student',$2,'Test College','student')",
            [id, `${id}@example.test`],
          );
          await db.query(
            "INSERT INTO students(student_id,program,semester,batch_id) VALUES ($1,'B.Tech',5,$2)",
            [id, await ensureBatch("B.Tech", 2024)],
          );
          let profile = (
            await db.query(
              "SELECT s.*, b.name AS batch_name FROM students s JOIN academic_batches b ON b.id=s.batch_id WHERE student_id=$1",
              [id],
            )
          ).rows[0];
          assert.equal(profile.batch_name, "B.Tech 2024-28");
          const originalBatch = profile.batch_id;
          await db.query("UPDATE students SET semester=6 WHERE student_id=$1", [
            id,
          ]);
          profile = (
            await db.query("SELECT * FROM students WHERE student_id=$1", [id])
          ).rows[0];
          assert.equal(profile.batch_id, originalBatch);
          const corrected = await request(`/admin/students/${id}`, {
            method: "PATCH",
            body: {
              roll_no: "101",
              program: "B.Tech",
              semester: 6,
              third_semester_year: "retired field",
            },
          });
          assert.equal(corrected.status, 200);
          assert.equal(corrected.data.student.batch_id, originalBatch);
          assert.equal(
            Object.hasOwn(corrected.data.student, "third_semester_year"),
            false,
          );
          assert.equal(
            (
              await db.query("SELECT name FROM academic_batches WHERE id=$1", [
                corrected.data.student.batch_id,
              ])
            ).rows[0].name,
            "B.Tech 2024-28",
          );
          const existingBatch = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "B.Tech",
              start_year: 2025,
              students: [
                {
                  name: "First Batch Student",
                  email: `${randomUUID()}@example.test`,
                  roll_no: "first",
                },
              ],
            },
          });
          assert.equal(existingBatch.status, 201);
          const imported = await request("/admin/students/import", {
            method: "POST",
            body: {
              students: [
                {
                  name: "Imported Student",
                  email: `${randomUUID()}@example.test`,
                  institution: "Test College",
                  roll_no: "102",
                  program: "B.Tech",
                  semester: 3,
                  third_semester_year: "ignored legacy column",
                  batch_name: existingBatch.data.batch.name,
                },
              ],
            },
          });
          assert.equal(imported.data.summary.created, 1);
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM students WHERE batch_id=$1",
                [originalBatch],
              )
            ).rows[0].n,
            1,
          );
        },
      );
      await t.test(
        "batch upload is atomic, derives ending years and preserves existing credentials",
        async () => {
          const batchStart = new Date().getFullYear();
          const email = `${randomUUID()}@example.test`;
          const row = {
            name: "Batch Student",
            email,
            department: "CSE",
            institution: "College",
            roll_no: "upload-1",
            program: "B.Tech",
            semester: 3,
            third_semester_year: 1999,
          };
          const mismatch = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "BCA",
              start_year: batchStart + 1,
              end_year: 2034,
              students: [row],
            },
          });
          assert.equal(mismatch.status, 400);
          assert.match(mismatch.data.error, /starting year/);
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM academic_batches WHERE start_year=$1",
                [batchStart + 1],
              )
            ).rowCount,
            0,
          );
          const bad = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "B.Tech",
              start_year: batchStart,
              end_year: 2034,
              students: [row, { ...row, email: "invalid" }],
            },
          });
          assert.equal(bad.status, 400);
          assert.match(bad.data.error, /Row 3/);
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM academic_batches WHERE program='B.Tech' AND start_year=$1",
                [batchStart],
              )
            ).rowCount,
            0,
          );
          assert.equal(
            (await db.query("SELECT 1 FROM users WHERE email=$1", [email]))
              .rowCount,
            0,
          );
          const created = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "B.Tech",
              start_year: batchStart,
              students: [row],
            },
          });
          assert.equal(created.status, 201);
          assert.equal(
            created.data.batch.name,
            `B.Tech ${batchStart}-${String(batchStart + 4).slice(-2)}`,
          );
          assert.equal(created.data.summary.created, 1);
          const before = (
            await db.query(
              "SELECT u.password, s.* FROM users u JOIN students s ON s.student_id=u.id WHERE email=$1",
              [email],
            )
          ).rows[0];
          assert.equal(before.batch_id, created.data.batch.id);
          assert.equal(before.semester, 1);
          assert.equal(
            (
              await db.query(
                "SELECT department,institution FROM users WHERE email=$1",
                [email],
              )
            ).rows[0].institution,
            "University of Calcutta",
          );
          const updated = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "B.Tech",
              start_year: batchStart,
              end_year: 2099,
              students: [{ ...row, name: "Updated Student" }],
            },
          });
          assert.equal(updated.data.summary.updated, 1);
          assert.equal(updated.data.batch.end_year, batchStart + 4);
          const after = (
            await db.query(
              "SELECT u.password,s.* FROM users u JOIN students s ON s.student_id=u.id WHERE email=$1",
              [email],
            )
          ).rows[0];
          assert.equal(after.password, before.password);
          assert.equal(
            after.last_upgrade_revision,
            before.last_upgrade_revision,
          );
          assert.equal(
            (
              await request("/admin/batches", {
                method: "POST",
                body: {
                  program: "B.Tech",
                  start_year: batchStart,
                  end_year: 2034,
                  students: [row],
                },
              })
            ).status,
            201,
          );
          const edited = await request(
            `/admin/batches/${created.data.batch.id}`,
            {
              method: "PATCH",
              body: {
                name: "B.Tech 2031-36",
                start_year: 2031,
                end_year: 2099,
              },
            },
          );
          assert.equal(edited.status, 200);
          assert.equal(
            (
              await db.query(
                "SELECT end_year FROM academic_batches WHERE id=$1",
                [edited.data.id],
              )
            ).rows[0].end_year,
            2035,
          );
        },
      );

      await t.test(
        "batch ending years use two semesters per year and round up partial years",
        async () => {
          await db.query(
            "INSERT INTO academic_programmes(program,semester_count) VALUES ('Odd Course',5)",
          );
          const batchStart = new Date().getFullYear();
          for (const [program, expectedEnd] of [
            ["B.Tech", batchStart + 4],
            ["Odd Course", batchStart + 3],
          ]) {
            const result = await request("/admin/batches", {
              method: "POST",
              body: {
                program,
                start_year: batchStart,
                students: [
                  {
                    name: "Duration Student",
                    email: `${randomUUID()}@example.test`,
                    institution: "College",
                    roll_no: randomUUID(),
                    program,
                    semester: 1,
                  },
                ],
              },
            });
            assert.equal(result.status, 201);
            assert.equal(result.data.batch.end_year, expectedEnd);
            assert.equal(
              result.data.batch.name,
              `${program} ${batchStart}-${String(expectedEnd).slice(-2)}`,
            );
          }
        },
      );
      await t.test(
        "cohort edits preserve records and upgrade markers, and manual assignment is unavailable",
        async () => {
          const before = (
            await db.query(
              "SELECT last_upgrade_revision FROM students WHERE student_id=$1",
              [otherStudent],
            )
          ).rows[0];
          const corrected = await request(`/admin/batches/${otherBatch}`, {
            method: "PATCH",
            body: { start_year: 2027 },
          });
          assert.equal(corrected.status, 200);
          const after = (
            await db.query(
              "SELECT b.start_year,s.last_upgrade_revision FROM students s JOIN academic_batches b ON b.id=s.batch_id WHERE student_id=$1",
              [otherStudent],
            )
          ).rows[0];
          assert.equal(after.start_year, 2027);
          assert.equal(
            after.last_upgrade_revision,
            before.last_upgrade_revision,
          );
          assert.equal(
            (
              await db.query(
                "SELECT COUNT(*)::int AS n FROM student_attendances WHERE student_id=$1",
                [otherStudent],
              )
            ).rows[0].n,
            2,
          );
          const detail = await request(`/admin/batches/${corrected.data.id}`);
          assert.equal(detail.data.students[0].id, otherStudent);
          assert.equal(
            (
              await request(`/admin/batches/${corrected.data.id}/students`, {
                method: "PATCH",
                body: { studentIds: [student] },
              })
            ).status,
            404,
          );
        },
      );
      await t.test(
        "retained dates keep their semester and do not appear in another student's report",
        async () => {
          const id = randomUUID();
          await db.query(
            "INSERT INTO users(id,name,email,institution,role) VALUES ($1,'New Cohort',$2,'College','student')",
            [id, `${id}@example.test`],
          );
          await db.query(
            "INSERT INTO students(student_id,program,semester,batch_id) VALUES ($1,'BCA',1,$2)",
            [id, await ensureBatch("BCA", 2034)],
          );
          const report = await request("/subject/s1/reports", {
            role: "student",
            id,
          });
          assert.equal(report.status, 200);
          assert.equal(report.data.totalClasses, 0);
          assert.deepEqual(report.data.recentAttendance, []);
          try {
            await db.query(
              "UPDATE subjects SET semester=2 WHERE subject_id='s1'",
            );
            const retained = await db.query(
              "SELECT DISTINCT program,semester FROM student_attendances WHERE student_id=$1",
              [otherStudent],
            );
            assert.deepEqual(retained.rows, [{ program: "BCA", semester: 1 }]);
          } finally {
            await db.query(
              "UPDATE subjects SET semester=1 WHERE subject_id='s1'",
            );
          }
        },
      );
      await t.test(
        "programmes are admin-managed, rename linked records atomically and guard used semesters",
        async () => {
          assert.equal(
            (
              await request("/admin/programmes", {
                role: "student",
                id: otherStudent,
              })
            ).status,
            403,
          );
          const created = await request("/admin/programmes", {
            method: "POST",
            body: { program: "New Course", semesters: 6 },
          });
          assert.equal(created.status, 201);
          assert.deepEqual(created.data.semesters, [1, 2, 3, 4, 5, 6]);
          assert.equal(
            (
              await request("/admin/programmes", {
                method: "POST",
                body: { program: "new course", semesters: 6 },
              })
            ).status,
            409,
          );
          assert.equal(
            (
              await request("/admin/programmes/BCA", {
                method: "PATCH",
                body: { program: "Renamed BCA", semesters: 2 },
              })
            ).status,
            409,
          );
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM academic_programmes WHERE program='Renamed BCA'",
              )
            ).rowCount,
            0,
          );
          const renamed = await request("/admin/programmes/BCA", {
            method: "PATCH",
            body: { program: "Renamed BCA", semesters: 6 },
          });
          assert.equal(renamed.status, 200);
          for (const table of [
            "students",
            "subjects",
            "academic_batches",
            "student_attendances",
            "attendance_archives",
          ]) {
            assert.equal(
              (
                await db.query(
                  `SELECT COUNT(*)::int AS n FROM ${table} WHERE program='BCA'`,
                )
              ).rows[0].n,
              0,
            );
            assert.ok(
              (
                await db.query(
                  `SELECT COUNT(*)::int AS n FROM ${table} WHERE program='Renamed BCA'`,
                )
              ).rows[0].n > 0,
            );
          }
          const linked = (
            await db.query(
              "SELECT s.batch_id, b.program, b.name FROM students s JOIN academic_batches b ON b.id=s.batch_id WHERE s.student_id=$1",
              [otherStudent],
            )
          ).rows[0];
          assert.match(linked.name, /^Renamed BCA \d{4}-\d{2}$/);
          const dates = (
            await db.query(
              "SELECT start_year,end_year FROM academic_batches WHERE id=$1",
              [linked.batch_id],
            )
          ).rows[0];
          assert.equal(dates.end_year, dates.start_year + 3);
          assert.equal(
            (await request("/admin/programmes")).data.programmes.find(
              (p) => p.program === "Renamed BCA",
            ).semesters.length,
            6,
          );
          await db.query(
            "UPDATE academic_batches SET name='Nonstandard name' WHERE id=$1",
            [linked.batch_id],
          );
          assert.equal(
            (
              await db.query("SELECT name FROM academic_batches WHERE id=$1", [
                linked.batch_id,
              ])
            ).rows[0].name,
            linked.name,
          );
        },
      );
      await t.test(
        "deletion guards linked programmes and batches but permits empty records",
        async () => {
          assert.equal(
            (await request(`/admin/batches/${batch}`, { method: "DELETE" }))
              .status,
            409,
          );
          assert.equal(
            (await request("/admin/programmes/B.Tech", { method: "DELETE" }))
              .status,
            409,
          );
          const empty = await ensureBatch("New Course", 2010);
          assert.ok(
            (await request("/admin/progression")).data.batches.some(
              (b) => b.id === empty && b.students === 0,
            ),
          );
          assert.equal(
            (
              await request("/admin/programmes/New%20Course", {
                method: "DELETE",
              })
            ).status,
            409,
          );
          assert.equal(
            (await request(`/admin/batches/${empty}`, { method: "DELETE" }))
              .status,
            200,
          );
          assert.equal(
            (
              await request("/admin/programmes/New%20Course", {
                method: "DELETE",
              })
            ).status,
            200,
          );
          assert.equal(
            (await request(`/admin/batches/${empty}`, { method: "DELETE" }))
              .status,
            404,
          );
        },
      );
      await t.test(
        "batch import infers the odd semester and configured student defaults override row values",
        async () => {
          const year = new Date().getFullYear();
          const email = `${randomUUID()}@example.test`;
          const imported = await request("/admin/batches", {
            method: "POST",
            body: {
              program: "B.Tech",
              start_year: year - 1,
              students: [
                {
                  name: "Batch Identity",
                  email,
                  roll_no: "batch-odd",
                  semester: 8,
                  department: "Wrong",
                  institution: "Wrong",
                },
              ],
            },
          });
          assert.equal(imported.status, 201);
          const student = (
            await db.query(
              "SELECT s.semester,u.department,u.institution FROM students s JOIN users u ON u.id=s.student_id WHERE email=$1",
              [email],
            )
          ).rows[0];
          assert.equal(student.semester, 3);
          assert.equal(student.department, "Computer Science and Engineering");
          assert.equal(student.institution, "University of Calcutta");
          await require("../config/studentDefaults").syncStudentDefaults(db);
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM users WHERE role='student' AND (institution <> $1 OR department <> $2)",
                [student.institution, student.department],
              )
            ).rowCount,
            0,
          );
          assert.equal(
            fs
              .readFileSync(
                path.join(__dirname, "../../public/batch_import_template.csv"),
                "utf8",
              )
              .trim(),
            "name,email,roll_no",
          );
          assert.equal(
            fs
              .readFileSync(
                path.join(
                  __dirname,
                  "../../public/data/teacher_import_template.csv",
                ),
                "utf8",
              )
              .trim()
              .split(/\r?\n/).length,
            1,
          );
        },
      );
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.pool.end();
      await setup.query(`DROP DATABASE "${database}"`);
      if (migrationRoleCreated)
        await setup.query(`DROP ROLE "${migrationRole}"`);
      await setup.end();
    }
  },
);
