const { fail } = require("../utils/validation");

function parseStartMonth(value) {
  if (
    typeof value !== "string" ||
    !/^(19\d{2}|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(value)
  ) {
    fail("Choose a valid semester start month and year.");
  }
  return `${value}-01`;
}

async function refreshCurrentAttendance(client) {
  await client.query(`UPDATE subjects su SET total_students = (
    SELECT COUNT(*) FROM enrollments e JOIN students s ON s.student_id=e.student_id
    WHERE e.subject_id=su.subject_id AND s.status='active'
      AND s.term_revision=(SELECT revision FROM academic_settings)
  )`);
  await client.query(`UPDATE students s SET attendance_percentage = (
    SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
    FROM current_student_attendances a WHERE a.student_id = s.student_id
  )`);
}

async function requireAttendanceMonth(client, date) {
  const {
    rows: [term],
  } =
    await client.query(`SELECT t.revision, t.requires_upgrade, TO_CHAR(t.start_month, 'YYYY-MM-DD') AS starts_on
    FROM academic_terms t JOIN academic_settings a ON a.revision=t.revision`);
  if (term?.requires_upgrade)
    fail(
      "Upgrade students before recording attendance for the new academic cycle.",
    );
  if (!term?.starts_on)
    fail(
      "The admin must save the semester start month before attendance can be recorded.",
    );
  if (date < term.starts_on)
    fail(
      `Attendance cannot be before the semester start month (${term.starts_on.slice(0, 7)}).`,
    );
  return term;
}

module.exports = {
  parseStartMonth,
  refreshCurrentAttendance,
  requireAttendanceMonth,
};
