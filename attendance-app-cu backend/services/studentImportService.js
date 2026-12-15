const { studentDefaults } = require("../config/studentDefaults");
const bcrypt = require("bcryptjs");
const { DEFAULT_ACCOUNT_PASSWORD } = require("../config/accounts");
const { fail } = require("../utils/validation");

function validateStudentRows(rows) {
  if (!Array.isArray(rows) || !rows.length)
    fail(
      "Upload the student CSV template containing at least one student row.",
    );
  if (rows.length > 2000)
    fail("A maximum of 2,000 students can be imported at once.");
  const seen = new Map();
  const rowErrors = [];
  rows.forEach((row, index) => {
    const email = String(row?.email || "")
      .trim()
      .toLowerCase();
    if (email && seen.has(email))
      rowErrors.push({
        row: index + 2,
        email,
        error: `Email is repeated in this file (first appears on row ${seen.get(email)}).`,
      });
    else if (email) seen.set(email, index + 2);
  });
  if (rowErrors.length) {
    const error = new Error(
      "The file contains duplicate email addresses. Correct these rows and import again.",
    );
    error.statusCode = 400;
    error.rowErrors = rowErrors;
    throw error;
  }
}

// The caller owns the transaction, allowing partial student imports or atomic batch imports.
async function importStudentRow(client, row, batchId = null) {
  row = row || {};
  const name = String(row.name || "").trim();
  const email = String(row.email || "")
    .trim()
    .toLowerCase();
  const { department, institution } = studentDefaults;
  const rollNo = String(row.roll_no || "").trim();
  const program = String(row.program || "").trim();
  const semester = Number(row.semester);
  const avatar = String(row.avatar || "").trim() || null;
  if (!name || !email || !institution || !rollNo || !program || !row.semester)
    fail(
      "name, email, institution, roll_no, program, and semester are required.",
    );
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail("Email address is not valid.");
  if (
    !Number.isInteger(semester) ||
    !(
      await client.query(
        "SELECT 1 FROM academic_programmes WHERE program = $1 AND $2 BETWEEN 1 AND semester_count",
        [program, semester],
      )
    ).rowCount
  )
    fail(
      "Invalid program and semester combination. Use the configured programme names and semesters.",
    );
  if (!batchId) {
    const batchName = String(row.batch_name || "").trim();
    if (!batchName)
      fail(
        "batch_name is required. Select a batch already created in Batches.",
      );
    const {
      rows: [batch],
    } = await client.query(
      "SELECT id FROM academic_batches WHERE name=$1 AND program=$2 FOR NO KEY UPDATE",
      [batchName, program],
    );
    if (!batch)
      fail(
        "Batch not found for this programme. Create the batch and its first students in Batches.",
      );
    const members = await client.query(
      "SELECT DISTINCT semester FROM students WHERE batch_id=$1 AND status='active'",
      [batch.id],
    );
    if (!members.rows.some((member) => member.semester === semester))
      fail("The semester must match an active semester in the selected batch.");
    batchId = batch.id;
  }
  const existing = await client.query(
    "SELECT id, role FROM users WHERE LOWER(email) = $1 FOR UPDATE",
    [email],
  );
  if (existing.rowCount) {
    const user = existing.rows[0];
    if (user.role !== "student")
      fail("This email belongs to a non-student account; it was not changed.");
    const profile = await client.query(
      "SELECT student_id, status, batch_id, program, semester FROM students WHERE student_id=$1 FOR UPDATE",
      [user.id],
    );
    if (!profile.rowCount)
      fail("The account is marked as a student but has no student profile.");
    if (profile.rows[0].status === "passed")
      fail("Passed students cannot be reimported into an active batch.");
    // Preserve account credentials, attendance, face data and progression markers.
    await client.query(
      `UPDATE users SET name = $1, department = $2, institution = $3,
      avatar = COALESCE($4, avatar) WHERE id = $5`,
      [name, department, institution, avatar, user.id],
    );
    await client.query(
      `UPDATE students SET roll_no = $1, program = $2, semester = $3,
      batch_id = COALESCE($5::uuid, batch_id) WHERE student_id = $4`,
      [rollNo, program, semester, user.id, batchId],
    );
    return {
      email,
      status: "updated",
      message: "Existing student updated; email and password preserved.",
    };
  }
  const hashed = await bcrypt.hash(DEFAULT_ACCOUNT_PASSWORD, 10);
  const result = await client.query(
    `INSERT INTO users(name, email, password, department, institution, role, avatar)
    VALUES ($1,$2,$3,$4,$5,'student',$6) RETURNING id`,
    [
      name,
      email,
      hashed,
      department,
      institution,
      avatar || "https://i.pravatar.cc/150",
    ],
  );
  await client.query(
    `INSERT INTO students(student_id, roll_no, program, semester, batch_id)
    VALUES ($1,$2,$3,$4,$5)`,
    [result.rows[0].id, rollNo, program, semester, batchId],
  );
  return {
    email,
    status: "created",
    message: "Student created.",
    temporaryPassword: DEFAULT_ACCOUNT_PASSWORD,
  };
}
module.exports = { validateStudentRows, importStudentRow };
