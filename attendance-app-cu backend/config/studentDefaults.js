const STUDENT_DEPARTMENT = String(
  process.env.STUDENT_DEPARTMENT || "Computer Science and Engineering",
).trim();
const STUDENT_INSTITUTION = String(
  process.env.STUDENT_INSTITUTION || "University of Calcutta",
).trim();
if (!STUDENT_DEPARTMENT || !STUDENT_INSTITUTION)
  throw new Error("Student department and institution cannot be blank");
const studentDefaults = {
  department: STUDENT_DEPARTMENT,
  institution: STUDENT_INSTITUTION,
};
async function syncStudentDefaults(client) {
  await client.query(
    `UPDATE users SET department=$1, institution=$2 WHERE role='student'
    AND (department IS DISTINCT FROM $1 OR institution IS DISTINCT FROM $2)`,
    [STUDENT_DEPARTMENT, STUDENT_INSTITUTION],
  );
}
module.exports = { studentDefaults, syncStudentDefaults };
