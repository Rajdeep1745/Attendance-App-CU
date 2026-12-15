const db = require("../config/db");
const { fail, isUuid } = require("../utils/validation");
const { saveTeachingTeam } = require("../services/teachingTeamService");
const {
  parseStartMonth,
  refreshCurrentAttendance,
} = require("../services/academicTermService");

exports.getState = async (_req, res) => {
  const settings =
    await db.query(`SELECT a.*, t.requires_upgrade, TO_CHAR(t.start_month, 'YYYY-MM') AS start_month
    FROM academic_settings a JOIN academic_terms t ON t.revision = a.revision`);
  const batches = await db.query(`SELECT b.*, course.max_semester,
    COUNT(s.student_id)::int AS students,
    COUNT(s.student_id) FILTER (WHERE s.status = 'active')::int AS active_students,
    ARRAY_AGG(DISTINCT s.semester ORDER BY s.semester) FILTER (WHERE s.status = 'active') AS semesters,
    COUNT(s.student_id) FILTER (WHERE s.status = 'active' AND s.last_upgrade_revision < a.revision
      AND a.parity IS NOT NULL AND s.semester % 2 <> CASE a.parity WHEN 'even' THEN 0 ELSE 1 END)::int AS eligible_students,
    COUNT(s.student_id) FILTER (WHERE s.status = 'active' AND s.last_upgrade_revision < a.revision
      AND a.parity IS NOT NULL AND s.semester % 2 <> CASE a.parity WHEN 'even' THEN 0 ELSE 1 END
      AND s.semester >= course.max_semester)::int AS final_students,
    COALESCE((SELECT json_agg(changes ORDER BY changes.from_semester) FROM (
      SELECT st.semester AS from_semester,
        (SELECT st.semester + 1 FROM academic_programmes p
          WHERE p.program = st.program AND st.semester < p.semester_count) AS to_semester,
        COUNT(*)::int AS students
      FROM students st WHERE st.batch_id = b.id AND st.status = 'active'
        AND st.last_upgrade_revision < a.revision AND a.parity IS NOT NULL
        AND st.semester % 2 <> CASE a.parity WHEN 'even' THEN 0 ELSE 1 END
      GROUP BY st.program, st.semester
    ) changes), '[]'::json) AS semester_changes
    FROM academic_batches b CROSS JOIN academic_settings a
    LEFT JOIN students s ON s.batch_id = b.id
    LEFT JOIN LATERAL (SELECT semester_count AS max_semester FROM academic_programmes p WHERE p.program = b.program) course ON TRUE
    GROUP BY b.id, a.parity, a.revision, course.max_semester
    ORDER BY b.program, b.start_year DESC NULLS LAST, b.name`);
  res.json({
    settings: settings.rows[0],
    batches: batches.rows,
    current_year: new Date().getFullYear(),
  });
};

exports.setParity = async (req, res) => {
  const { parity, academic_year, start_month, revision } = req.body;
  if (!["even", "odd"].includes(parity)) fail("Choose even or odd semesters");
  if (
    academic_year !== undefined &&
    (!Number.isInteger(academic_year) ||
      academic_year < 1900 ||
      academic_year > 2199)
  )
    fail("Enter a valid academic starting year");
  const startDate =
    start_month === undefined ? null : parseStartMonth(start_month);
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT subject_id FROM subjects ORDER BY subject_id FOR UPDATE",
    );
    const {
      rows: [previous],
    } = await client.query("SELECT * FROM academic_settings FOR UPDATE");
    if (revision !== undefined && revision !== previous.revision)
      fail("Academic cycle changed. Refresh and try again.", 409);
    const year = academic_year ?? previous.academic_year;
    const changed =
      previous.parity !== parity || previous.academic_year !== year;
    if (!previous.parity && !startDate)
      fail("Choose the first semester start month before saving the cycle.");
    const nextRevision = previous.revision + (changed ? 1 : 0);
    if (changed) {
      const outgoing = await client.query(
        `SELECT 1 FROM students WHERE status='active'
        AND semester % 2 <> CASE $1 WHEN 'even' THEN 0 ELSE 1 END LIMIT 1`,
        [parity],
      );
      await client.query(
        "INSERT INTO academic_terms(revision, academic_year, parity, start_month, requires_upgrade) VALUES ($1,$2,$3,$4,$5)",
        [
          nextRevision,
          year,
          parity,
          startDate,
          Boolean(previous.parity && outgoing.rowCount),
        ],
      );
      await client.query(
        "UPDATE academic_settings SET parity=$1, academic_year=$2, revision=$3",
        [parity, year, nextRevision],
      );
      if (!previous.parity) {
        // Adopt existing installations' current attendance only during initial setup.
        await client.query(
          `UPDATE student_attendances a SET term_revision=$1 FROM students s
          WHERE a.student_id=s.student_id AND a.term_revision=$2
            AND a.program=s.program AND a.semester=s.semester
            AND s.semester % 2 = CASE $3 WHEN 'even' THEN 0 ELSE 1 END`,
          [nextRevision, previous.revision, parity],
        );
        await client.query(
          `UPDATE students SET term_revision=$1 WHERE status='active'
          AND semester % 2 = CASE $2 WHEN 'even' THEN 0 ELSE 1 END`,
          [nextRevision, parity],
        );
      }
    } else if (startDate) {
      await client.query(
        "UPDATE academic_terms SET start_month=$2 WHERE revision=$1",
        [nextRevision, startDate],
      );
    }
    await refreshCurrentAttendance(client);
    const result =
      await client.query(`SELECT a.*, t.requires_upgrade, TO_CHAR(t.start_month, 'YYYY-MM') AS start_month
      FROM academic_settings a JOIN academic_terms t ON t.revision=a.revision`);
    await client.query("COMMIT");
    res.json(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

exports.getBatch = async (req, res) => {
  if (!isUuid(req.params.batchId)) fail("Invalid batch ID");
  const batch = await db.query("SELECT * FROM academic_batches WHERE id = $1", [
    req.params.batchId,
  ]);
  if (!batch.rowCount) fail("Batch not found", 404);
  const students = await db.query(
    `SELECT s.student_id AS id, u.name, u.email, s.roll_no,
    s.program, s.semester, s.status
    FROM students s JOIN users u ON u.id = s.student_id WHERE s.batch_id = $1
    ORDER BY s.status, s.semester, s.roll_no, u.name`,
    [req.params.batchId],
  );
  res.json({ batch: batch.rows[0], students: students.rows });
};

// A batch is created only with a validated student list, in one transaction.
exports.createBatch = async (req, res) => {
  const {
    validateStudentRows,
    importStudentRow,
  } = require("../services/studentImportService");
  const { students, start_year } = req.body;
  const program = String(req.body.program || "").trim();
  if (!program) fail("Select a programme for the batch.");
  validateStudentRows(students);
  if (!Number.isInteger(start_year) || start_year < 1900 || start_year > 2199)
    fail("Choose a valid batch starting year.");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const {
      rows: [course],
    } = await client.query(
      "SELECT semester_count AS max_semester, CEIL(semester_count / 2.0)::int AS years FROM academic_programmes WHERE program = $1",
      [program],
    );
    if (!course?.years) fail("Choose a configured programme for the batch.");
    const {
      rows: [cycle],
    } = await client.query("SELECT * FROM academic_settings FOR SHARE");
    if (!cycle.parity)
      fail(
        "Set the academic cycle and start month on the dashboard before creating a batch.",
      );
    const semester =
      (cycle.academic_year - start_year) * 2 +
      (cycle.parity === "even" ? 2 : 1);
    if (semester < 1 || semester > course.max_semester)
      fail(
        "The starting year must place this batch in a current programme semester.",
      );
    const end_year = start_year + course.years;
    if (end_year > 2200) fail("Choose an earlier batch starting year.");
    const name = `${program} ${start_year}-${String(end_year).slice(-2)}`;
    await client.query(
      `INSERT INTO academic_batches(program, start_year, end_year, name)
      VALUES ($1,$2,$3,$4) ON CONFLICT (program, start_year) DO NOTHING`,
      [program, start_year, end_year, name],
    );
    const {
      rows: [batch],
    } = await client.query(
      "SELECT * FROM academic_batches WHERE program = $1 AND start_year = $2 FOR NO KEY UPDATE",
      [program, start_year],
    );
    const results = [];
    for (const [index, row] of students.entries()) {
      try {
        results.push({
          row: index + 2,
          ...(await importStudentRow(
            client,
            { ...row, program, semester },
            batch.id,
          )),
        });
      } catch (error) {
        if (error.statusCode === 400)
          fail(`Row ${index + 2}: ${error.message}`);
        throw error;
      }
    }
    await client.query("COMMIT");
    res.set("Cache-Control", "no-store");
    res.status(201).json({
      batch,
      rows: results,
      summary: {
        total: results.length,
        created: results.filter((row) => row.status === "created").length,
        updated: results.filter((row) => row.status === "updated").length,
        failed: 0,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

exports.editBatch = async (req, res) => {
  const { batchId } = req.params;
  const startYear = req.body.start_year;
  if (
    !isUuid(batchId) ||
    !Number.isInteger(startYear) ||
    startYear < 1900 ||
    startYear > 2199
  )
    fail("Enter valid batch years");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    // Cohort corrections may merge two batches; lock their rows consistently.
    await client.query(
      "SELECT id FROM academic_batches ORDER BY id FOR NO KEY UPDATE",
    );
    const members = await client.query(
      "SELECT student_id FROM students WHERE batch_id = $1 ORDER BY student_id FOR UPDATE",
      [batchId],
    );
    if (!members.rowCount)
      fail("This batch no longer has students. Refresh and try again.", 409);
    const {
      rows: [source],
    } = await client.query("SELECT * FROM academic_batches WHERE id = $1", [
      batchId,
    ]);
    const {
      rows: [course],
    } = await client.query(
      "SELECT CEIL(semester_count / 2.0)::int AS years FROM academic_programmes WHERE program = $1",
      [source.program],
    );
    if (!course?.years) fail("The programme has no configured semesters.");
    const effectiveEnd = startYear + course.years;
    if (effectiveEnd > 2200) fail("Choose an earlier batch starting year.");
    const {
      rows: [existing],
    } = await client.query(
      "SELECT * FROM academic_batches WHERE program = $1 AND start_year = $2",
      [source.program, startYear],
    );
    if (existing)
      await client.query(
        "UPDATE academic_batches SET end_year = $2 WHERE id = $1",
        [existing.id, effectiveEnd],
      );
    else
      await client.query(
        "UPDATE academic_batches SET start_year = $2, end_year = $3 WHERE id = $1",
        [source.id, startYear, effectiveEnd],
      );
    const ids = members.rows.map((row) => row.student_id);
    const moved = await client.query(
      `UPDATE students SET batch_id = $2
      WHERE student_id = ANY($1::uuid[]) RETURNING batch_id`,
      [ids, existing?.id || source.id],
    );
    const target = moved.rows[0].batch_id;
    if (target !== source.id)
      await client.query(
        "DELETE FROM academic_batches WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM students WHERE batch_id = $1)",
        [source.id],
      );
    await client.query("COMMIT");
    res.json({ id: target, updated: members.rowCount });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

exports.setTeachingTeam = async (req, res) => {
  const subject = await saveTeachingTeam(
    req.params.subjectId,
    req.body.teacherId || null,
    req.body.assistantIds || [],
  );
  res.json({ subject, message: "Teaching team updated" });
};

exports.upgrade = async (req, res) => {
  const { batchId, revision } = req.body;
  if (!Number.isInteger(revision) || (batchId && !isUuid(batchId)))
    fail("Invalid upgrade request");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    // Attendance writes lock subjects before students. Use the same order to prevent deadlocks.
    await client.query(
      "SELECT subject_id FROM subjects ORDER BY subject_id FOR UPDATE",
    );
    const {
      rows: [settings],
    } = await client.query("SELECT * FROM academic_settings FOR UPDATE");
    if (!settings.parity || settings.revision !== revision)
      fail("Semester selection changed. Refresh and try again.", 409);
    const { rows: batches } = await client.query(
      `SELECT * FROM academic_batches
      WHERE ($1::uuid IS NULL OR id = $1) ORDER BY id FOR NO KEY UPDATE`,
      [batchId || null],
    );
    let upgraded = 0;
    let passed = 0;
    for (const batch of batches) {
      const { rows: students } = await client.query(
        `SELECT s.*,
        (SELECT s.semester + 1 FROM academic_programmes p
          WHERE p.program = s.program AND s.semester < p.semester_count) AS next_semester
        FROM students s WHERE batch_id = $1 AND status = 'active' AND last_upgrade_revision < $2
        ORDER BY student_id FOR UPDATE OF s`,
        [batch.id, revision],
      );
      // Each batch can move only once per parity change. Only the outgoing parity advances.
      const eligible = students.filter(
        (s) => s.semester % 2 !== (settings.parity === "even" ? 0 : 1),
      );
      if (!eligible.length) continue;
      for (const student of eligible) {
        if (
          student.next_semester &&
          Number(student.next_semester) !== student.semester + 1
        )
          fail("Programme semesters must be consecutive before upgrading", 409);
        await client.query(
          `INSERT INTO attendance_archives
          (student_id, program, semester, subject_id, subject_name, total_classes, attended_classes)
          SELECT $1, su.program, su.semester, su.subject_id, su.name, COUNT(a.id)::int,
            COUNT(a.id) FILTER (WHERE a.present)::int
          FROM subjects su LEFT JOIN student_attendances a ON a.subject_id = su.subject_id AND a.student_id = $1
            AND a.program = $2 AND a.semester = $3 AND a.term_revision = $4
            AND a.date >= COALESCE((SELECT start_month FROM academic_terms WHERE revision=$4), '-infinity'::date)
          WHERE su.program = $2 AND su.semester = $3
          GROUP BY su.subject_id, su.name`,
          [
            student.student_id,
            student.program,
            student.semester,
            student.term_revision,
          ],
        );
        if (!student.next_semester) {
          // Refresh retained earlier semesters before removing dated records at graduation.
          await client.query(
            `INSERT INTO attendance_archives
            (student_id, program, semester, subject_id, subject_name, total_classes, attended_classes)
            SELECT a.student_id, a.program, a.semester, a.subject_id, su.name,
              COUNT(*)::int, COUNT(*) FILTER (WHERE a.present)::int
            FROM student_attendances a JOIN subjects su ON su.subject_id = a.subject_id
            WHERE a.student_id = $1 AND (a.program <> $2 OR a.semester <> $3)
              AND a.date >= COALESCE((SELECT start_month FROM academic_terms WHERE revision=a.term_revision), '-infinity'::date)
            GROUP BY a.student_id, a.program, a.semester, a.subject_id, su.name
            ON CONFLICT (student_id, program, semester, subject_id) DO UPDATE SET
              total_classes = EXCLUDED.total_classes, attended_classes = EXCLUDED.attended_classes`,
            [student.student_id, student.program, student.semester],
          );
          await client.query(
            "DELETE FROM student_attendances WHERE student_id = $1",
            [student.student_id],
          );
        }
        await client.query(
          `UPDATE students SET semester = COALESCE($2, semester),
          status = CASE WHEN $2::integer IS NULL THEN 'passed' ELSE 'active' END,
          attendance_percentage = 0, last_upgrade_revision = $3, term_revision = $3 WHERE student_id = $1`,
          [student.student_id, student.next_semester, revision],
        );
        if (student.next_semester) upgraded++;
        else passed++;
      }
    }
    if (upgraded || passed) {
      await client.query(
        "UPDATE academic_terms SET requires_upgrade=false WHERE revision=$1",
        [revision],
      );
    }
    // Old session dates must not leak into a new cohort's subject reports.
    await client.query(`DELETE FROM subject_attendances sa WHERE NOT EXISTS
      (SELECT 1 FROM student_attendances a WHERE a.subject_id = sa.subject_id AND a.date = sa.date)`);
    await client.query(`UPDATE subject_attendances sa SET
      presences = (SELECT COUNT(*) FROM student_attendances a WHERE a.subject_id = sa.subject_id AND a.date = sa.date AND a.present),
      attendance_percentage = (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / COUNT(*))
        FROM student_attendances a WHERE a.subject_id = sa.subject_id AND a.date = sa.date)`);
    await client.query("COMMIT");
    res.json({ upgraded, passed });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

// Compatibility for older admin clients that assigned a single assistant.
exports.setAssistant = async (req, res) => {
  const current = await db.query(
    "SELECT teacher_id FROM subjects WHERE subject_id = $1",
    [req.params.subjectId],
  );
  if (!current.rowCount) fail("Subject not found", 404);
  const subject = await saveTeachingTeam(
    req.params.subjectId,
    current.rows[0].teacher_id,
    req.body.assistantId ? [req.body.assistantId] : [],
  );
  res.json({ subject });
};

exports.getHistory = async (req, res) => {
  const {
    rows: [student],
  } = await db.query(
    `SELECT status, program, semester FROM students WHERE student_id = $1`,
    [req.user.id],
  );
  if (!student) fail("Student not found", 404);
  const history = await db.query(
    `SELECT *,
    COALESCE(ROUND(100.0 * attended_classes / NULLIF(total_classes, 0), 1), 0) AS percentage
    FROM attendance_archives WHERE student_id = $1 ORDER BY semester, subject_name`,
    [req.user.id],
  );
  res.json({
    ...student,
    history: student.status === "passed" ? history.rows : [],
  });
};

exports.deleteBatch = async (req, res) => {
  if (!isUuid(req.params.batchId)) fail("Invalid batch ID");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const batch = await client.query(
      "SELECT id FROM academic_batches WHERE id=$1 FOR UPDATE",
      [req.params.batchId],
    );
    if (!batch.rowCount) fail("Batch not found", 404);
    if (
      (
        await client.query("SELECT 1 FROM students WHERE batch_id=$1 LIMIT 1", [
          req.params.batchId,
        ])
      ).rowCount
    )
      fail(
        "Only empty batches can be deleted. This batch still contains students.",
        409,
      );
    await client.query("DELETE FROM academic_batches WHERE id=$1", [
      req.params.batchId,
    ]);
    await client.query("COMMIT");
    res.json({ message: "Batch deleted" });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
