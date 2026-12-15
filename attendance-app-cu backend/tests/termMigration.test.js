const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const runMigrations = require("../scripts/migrations");

test(
  "migration preserves existing dated history and adopts only the current semester",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const url = new URL(process.env.TEST_DATABASE_URL);
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    assert.notEqual(url.port || "5432", "5432");
    const database = `migration_${randomUUID().replaceAll("-", "")}`;
    const setup = new Client({ connectionString: url.toString() });
    await setup.connect();
    await setup.query(`CREATE DATABASE "${database}"`);
    url.pathname = `/${database}`;
    const client = new Client({ connectionString: url.toString() });
    try {
      await client.connect();
      await client.query(
        fs.readFileSync(
          path.join(__dirname, "fixtures/schema-013.sql"),
          "utf8",
        ),
      );
      await client.query(
        "UPDATE academic_settings SET parity='even', academic_year=2026",
      );
      await client.query(
        "INSERT INTO academic_programmes(program,semester_count) VALUES ('CSE',8)",
      );
      await client.query(
        "INSERT INTO subjects(subject_id,name,program,semester) VALUES ('CS1','Earlier subject','CSE',1),('CS2','Current subject','CSE',2)",
      );
      const id = randomUUID();
      await client.query(
        "INSERT INTO users(id,name,email,institution,role) VALUES ($1,'Existing Student','existing@example.test','College','student')",
        [id],
      );
      await client.query(
        "INSERT INTO students(student_id,program,semester) VALUES ($1,'CSE',2)",
        [id],
      );
      await client.query(
        "INSERT INTO student_attendances(student_id,subject_id,date,present) VALUES ($1,'CS1','2026-06-01',true),($1,'CS2','2026-12-01',false)",
        [id],
      );
      // Reproduce an already-applied early 014, as seen on an existing installation.
      await client.query(
        fs.readFileSync(
          path.join(
            __dirname,
            "../db/migrations/014_academic_term_boundaries.sql",
          ),
          "utf8",
        ),
      );
      await client.query(
        "INSERT INTO schema_migrations(name) VALUES ('014_academic_term_boundaries.sql')",
      );
      await client.query(
        "ALTER TABLE academic_terms DROP COLUMN requires_upgrade",
      );
      await client.query("DROP VIEW current_term_enrollments");
      await runMigrations(client);
      assert.equal(
        (await client.query("SELECT requires_upgrade FROM academic_terms"))
          .rows[0].requires_upgrade,
        false,
      );
      assert.ok(
        (
          await client.query(
            "SELECT to_regclass('current_term_enrollments') AS name",
          )
        ).rows[0].name,
      );
      const history = await client.query(
        "SELECT subject_id,date::text,program,semester,term_revision,present FROM student_attendances ORDER BY semester",
      );
      assert.deepEqual(history.rows, [
        {
          subject_id: "CS1",
          date: "2026-06-01",
          program: "CSE",
          semester: 1,
          term_revision: null,
          present: true,
        },
        {
          subject_id: "CS2",
          date: "2026-12-01",
          program: "CSE",
          semester: 2,
          term_revision: 0,
          present: false,
        },
      ]);
      assert.equal(
        (await client.query("SELECT start_month FROM academic_terms")).rows[0]
          .start_month,
        null,
      );
      assert.equal(
        (
          await client.query(
            "SELECT COUNT(*)::int AS n FROM current_student_attendances",
          )
        ).rows[0].n,
        0,
      );
      await assert.rejects(
        client.query(
          "INSERT INTO student_attendances(student_id,subject_id,date,present) VALUES ($1,'CS2','2026-12-02',true)",
          [id],
        ),
        /admin must save/,
      );
      await client.query(
        "UPDATE academic_terms SET start_month='2026-11-01' WHERE revision=0",
      );
      assert.equal(
        (
          await client.query(
            "SELECT COUNT(*)::int AS n FROM current_student_attendances",
          )
        ).rows[0].n,
        1,
      );
      await runMigrations(client);
      assert.equal(
        (
          await client.query(
            "SELECT COUNT(*)::int AS n FROM student_attendances",
          )
        ).rows[0].n,
        2,
      );
      assert.equal(
        (await client.query("SELECT COUNT(*)::int AS n FROM schema_migrations"))
          .rows[0].n,
        16,
      );
    } finally {
      await client.end();
      await setup.query(`DROP DATABASE "${database}" WITH (FORCE)`);
      await setup.end();
    }
  },
);
