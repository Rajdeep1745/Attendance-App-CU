const db = require("../config/db");
const { fail, isDate, isUuid } = require("../utils/validation");
const { requireAttendanceMonth } = require("./academicTermService");

async function refreshAttendanceSummaries(client, subjectId, date, studentIds) {
  await client.query(
    `INSERT INTO subject_attendances (subject_id, date, attendance_percentage, presences)
     SELECT $1, $2::date,
       COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE present) / NULLIF(COUNT(*), 0)), 0),
       COUNT(*) FILTER (WHERE present)
     FROM student_attendances WHERE subject_id = $1 AND date = $2::date
     ON CONFLICT (subject_id, date) DO UPDATE SET
       attendance_percentage = EXCLUDED.attendance_percentage,
       presences = EXCLUDED.presences`,
    [subjectId, date],
  );
  await client.query(
    `UPDATE students s SET attendance_percentage = (
       SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
       FROM current_student_attendances a WHERE a.student_id = s.student_id
         AND a.program = s.program AND a.semester = s.semester
     ) WHERE s.student_id = ANY($1::uuid[])`,
    [studentIds],
  );
}

async function saveAttendance({
  subjectId,
  teacherId,
  date,
  records,
  complete,
  termRevision,
}) {
  if (typeof subjectId !== "string" || !subjectId.trim())
    fail("Subject ID is required");
  if (!isDate(date)) fail("date must be a valid YYYY-MM-DD date");
  if (!Array.isArray(records) || records.length === 0)
    fail("Attendance records are required");

  const ids = new Set();
  for (const record of records) {
    if (
      !record ||
      !isUuid(record.student_id) ||
      typeof record.present !== "boolean"
    ) {
      fail(
        "Each record must contain a valid student_id and a boolean present value",
      );
    }
    if (ids.has(record.student_id.toLowerCase()))
      fail("Duplicate student IDs are not allowed");
    ids.add(record.student_id.toLowerCase());
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize writes to a subject and lock students in a stable order so
    // concurrent subjects cannot overwrite a student's cached overall total.
    const subject = await client.query(
      "SELECT subject_id FROM subjects WHERE subject_id = $1 AND can_teach(subject_id, $2) FOR UPDATE",
      [subjectId, teacherId],
    );
    if (!subject.rowCount) fail("Subject not found", 404);
    const term = await requireAttendanceMonth(client, date);
    if (termRevision !== undefined && termRevision !== term.revision)
      fail(
        "The academic cycle changed. This draft belongs to an earlier semester.",
        409,
      );
    const enrolled = await client.query(
      `SELECT s.student_id FROM students s JOIN enrollments e ON e.student_id = s.student_id
       WHERE e.subject_id = $1 AND s.term_revision=(SELECT revision FROM academic_settings)
       ORDER BY s.student_id FOR UPDATE OF s`,
      [subjectId],
    );
    const enrolledIds = new Set(enrolled.rows.map((row) => row.student_id));
    if ([...ids].some((id) => !enrolledIds.has(id)))
      fail("One or more students are not enrolled in this subject");
    if (complete && [...enrolledIds].some((id) => !ids.has(id))) {
      fail("Attendance must be provided for every enrolled student");
    }
    await client.query(
      `INSERT INTO student_attendances (student_id, subject_id, date, present)
       SELECT student_id, $1, $2::date, present
       FROM UNNEST($3::uuid[], $4::boolean[]) AS entries(student_id, present)
       ON CONFLICT (student_id, subject_id, date) DO UPDATE SET present = EXCLUDED.present`,
      [subjectId, date, [...ids], records.map((row) => row.present)],
    );
    await refreshAttendanceSummaries(client, subjectId, date, [...ids]);
    const result = await client.query(
      "SELECT attendance_percentage FROM current_term_subject_attendances WHERE subject_id = $1 AND date = $2",
      [subjectId, date],
    );
    await client.query("COMMIT");
    return Number(result.rows[0].attendance_percentage);
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23514") fail(error.message);
    throw error;
  } finally {
    client.release();
  }
}

async function refreshAfterStudentDeletion(client) {
  await client.query(`UPDATE subjects s SET total_students = (
    SELECT COUNT(*) FROM enrollments e JOIN students st ON st.student_id=e.student_id
    WHERE e.subject_id = s.subject_id AND st.status='active'
      AND st.term_revision=(SELECT revision FROM academic_settings)
  )`);
  await client.query(`UPDATE subject_attendances summary SET
    presences = (SELECT COUNT(*) FROM student_attendances a
      WHERE a.subject_id = summary.subject_id AND a.date = summary.date AND a.present),
    attendance_percentage = (SELECT COALESCE(
      ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0)), 0)
      FROM student_attendances a
      WHERE a.subject_id = summary.subject_id AND a.date = summary.date)`);
}

module.exports = { saveAttendance, refreshAfterStudentDeletion };
