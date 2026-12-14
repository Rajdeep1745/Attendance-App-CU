const db = require("../config/db");
const { fail, isUuid } = require("../utils/validation");

const assistantDetailsSql = `COALESCE((
  SELECT json_agg(json_build_object('teacher_id', ta.teacher_id, 'name', u.name, 'email', u.email) ORDER BY u.name, ta.teacher_id)
  FROM subject_teaching_assistants ta JOIN users u ON u.id = ta.teacher_id
  WHERE ta.subject_id = s.subject_id
), '[]'::json)`;

async function saveTeachingTeam(subjectId, teacherId, assistantIds) {
  if (
    (teacherId && !isUuid(teacherId)) ||
    !Array.isArray(assistantIds) ||
    assistantIds.some((id) => !isUuid(id)) ||
    new Set(assistantIds.map((id) => id.toLowerCase())).size !==
      assistantIds.length
  ) {
    fail("Select valid, distinct teachers and teaching assistants");
  }
  teacherId = teacherId ? teacherId.toLowerCase() : null;
  assistantIds = assistantIds.map((id) => id.toLowerCase());
  if (teacherId && assistantIds.includes(teacherId))
    fail("The primary teacher cannot also be a teaching assistant");
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const subject = await client.query(
      "SELECT subject_id FROM subjects WHERE subject_id = $1 FOR UPDATE",
      [subjectId],
    );
    if (!subject.rowCount) fail("Subject not found", 404);
    const ids = [...assistantIds, ...(teacherId ? [teacherId] : [])];
    const teachers = await client.query(
      "SELECT teacher_id FROM teachers WHERE teacher_id = ANY($1::uuid[]) FOR KEY SHARE",
      [ids],
    );
    if (teachers.rowCount !== ids.length)
      fail("One or more selected teachers no longer exist");
    await client.query(
      "UPDATE subjects SET teacher_id = $2, assistant_id = $3 WHERE subject_id = $1",
      [subjectId, teacherId || null, assistantIds[0] || null],
    );
    await client.query(
      "DELETE FROM subject_teaching_assistants WHERE subject_id = $1",
      [subjectId],
    );
    await client.query(
      "INSERT INTO subject_teaching_assistants(subject_id,teacher_id) SELECT $1, UNNEST($2::uuid[])",
      [subjectId, assistantIds],
    );
    const result = await client.query(
      `SELECT s.*, u.name AS teacher_name, u.email AS teacher_email,
      ${assistantDetailsSql} AS teaching_assistants FROM subjects s LEFT JOIN users u ON u.id = s.teacher_id
      WHERE s.subject_id = $1`,
      [subjectId],
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { assistantDetailsSql, saveTeachingTeam };
