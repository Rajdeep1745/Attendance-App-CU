const db = require("../config/db");
const { fail } = require("../utils/validation");

exports.list = async (_req, res) => {
  const result = await db.query(`SELECT p.program,
    COALESCE(array_agg(s.semester ORDER BY s.semester) FILTER (WHERE s.semester IS NOT NULL), '{}') AS semesters,
    (SELECT COUNT(*)::int FROM students st WHERE st.program = p.program) AS students,
    (SELECT COUNT(*)::int FROM subjects su WHERE su.program = p.program) AS subjects
    FROM academic_programmes p LEFT JOIN academic_programme_semesters s ON s.program = p.program
    GROUP BY p.program ORDER BY p.program`);
  res.json({ programmes: result.rows });
};

exports.save = async (req, res) => {
  const program = String(req.body.program || "").trim();
  const semesters = req.body.semesters;
  const original = req.params.program;
  if (!program || program.length > 80 || /[\x00-\x1f\x7f]/.test(program))
    fail("Enter a programme name of up to 80 characters.");
  if (!Number.isInteger(semesters) || semesters < 1 || semesters > 32)
    fail("Choose between 1 and 32 semesters.");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    // Follow the same subject/cohort/student lock order used by progression.
    await client.query(
      "SELECT subject_id FROM subjects ORDER BY subject_id FOR UPDATE",
    );
    await client.query(
      "SELECT id FROM academic_batches ORDER BY id FOR NO KEY UPDATE",
    );
    await client.query(
      "SELECT student_id FROM students ORDER BY student_id FOR UPDATE",
    );
    await client.query(
      "SELECT program FROM academic_programmes ORDER BY program FOR UPDATE",
    );
    const existing = await client.query(
      "SELECT program FROM academic_programmes WHERE LOWER(program) = LOWER($1)",
      [program],
    );
    if (
      existing.rowCount &&
      (!original || existing.rows[0].program !== original)
    )
      fail("A programme with this name already exists.", 409);
    if (original) {
      if (
        !(
          await client.query(
            "SELECT 1 FROM academic_programmes WHERE program = $1",
            [original],
          )
        ).rowCount
      )
        fail("Programme not found.", 404);
      const used = await client.query(
        `SELECT MAX(semester) AS semester FROM (
        SELECT semester FROM students WHERE program = $1 UNION ALL
        SELECT semester FROM subjects WHERE program = $1
      ) used`,
        [original],
      );
      if (Number(used.rows[0].semester) > semesters)
        fail(
          "The semester count cannot exclude semesters currently used by students or subjects.",
          409,
        );
    }
    if (!original || original !== program)
      await client.query(
        "INSERT INTO academic_programmes(program) VALUES ($1)",
        [program],
      );
    await client.query(
      `INSERT INTO academic_programme_semesters(program, semester)
      SELECT $1, generate_series(1,$2::int) ON CONFLICT DO NOTHING`,
      [program, semesters],
    );
    if (original && original !== program) {
      await client.query("SET CONSTRAINTS students_batch_program_fk DEFERRED");
      // Populate the destination catalogue before enrollment triggers process the rename.
      await client.query(
        "UPDATE academic_batches SET program = $2 WHERE program = $1",
        [original, program],
      );
      await client.query(
        "UPDATE subjects SET program = $2 WHERE program = $1",
        [original, program],
      );
      await client.query(
        "UPDATE students SET program = $2 WHERE program = $1",
        [original, program],
      );
      await client.query(
        "UPDATE student_attendances SET program = $2 WHERE program = $1",
        [original, program],
      );
      await client.query(
        "UPDATE attendance_archives SET program = $2 WHERE program = $1",
        [original, program],
      );
      await client.query("DELETE FROM academic_programmes WHERE program = $1", [
        original,
      ]);
    }
    await client.query(
      "DELETE FROM academic_programme_semesters WHERE program = $1 AND semester > $2",
      [program, semesters],
    );
    // Re-evaluate derived dates after the catalogue's semester count changes.
    await client.query(
      "UPDATE academic_batches SET end_year = end_year WHERE program = $1",
      [program],
    );
    await client.query("COMMIT");
    res.status(original ? 200 : 201).json({
      program,
      semesters: Array.from({ length: semesters }, (_, i) => i + 1),
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

exports.remove = async (req, res) => {
  const program = req.params.program;
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    // Match progression's lock order, including empty batches that may be reused.
    await client.query(
      "SELECT subject_id FROM subjects ORDER BY subject_id FOR UPDATE",
    );
    await client.query(
      "SELECT id FROM academic_batches ORDER BY id FOR NO KEY UPDATE",
    );
    await client.query(
      "SELECT student_id FROM students ORDER BY student_id FOR UPDATE",
    );
    const found = await client.query(
      "SELECT 1 FROM academic_programmes WHERE program=$1 FOR UPDATE",
      [program],
    );
    if (!found.rowCount) fail("Programme not found", 404);
    const used = await client.query(
      `SELECT EXISTS(SELECT 1 FROM students WHERE program=$1)
      OR EXISTS(SELECT 1 FROM subjects WHERE program=$1) OR EXISTS(SELECT 1 FROM academic_batches WHERE program=$1)
      OR EXISTS(SELECT 1 FROM attendance_archives WHERE program=$1) AS used`,
      [program],
    );
    if (used.rows[0].used)
      fail(
        "Remove this programme's students, subjects and batches before deleting it. Programmes with attendance history cannot be deleted.",
        409,
      );
    await client.query("DELETE FROM academic_programmes WHERE program=$1", [
      program,
    ]);
    await client.query("COMMIT");
    res.json({ message: "Programme deleted" });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
