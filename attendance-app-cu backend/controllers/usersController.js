const { studentDefaults } = require("../config/studentDefaults");
const db = require("../config/db");
const bcrypt = require("bcryptjs");
const { isThreshold } = require("../utils/validation");

const buildInlineImageUrl = (file) =>
  `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;

// ---------------------------------------------------------
// GET CURRENT LOGGED-IN USER
// ---------------------------------------------------------

exports.getCurrentUser = async (req, res) => {
  try {
    const userId = req.user.id;
    const role = req.user.role;

    const userResult = await db.query(
      `SELECT
          id,
          name,
          email,
          role,
          department,
          institution,
          avatar
       FROM users
       WHERE id = $1`,
      [userId],
    );

    const user = userResult.rows[0];

    if (!user) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    // -----------------------------------------------------
    // TEACHER PROFILE
    // -----------------------------------------------------

    if (role === "teacher") {
      const teacherResult = await db.query(
        `SELECT
            default_mode,
            default_threshold
         FROM teachers
         WHERE teacher_id = $1`,
        [userId],
      );

      const teacher = teacherResult.rows[0];

      return res.json({
        ...user,
        default_mode: teacher?.default_mode,
        default_threshold: teacher?.default_threshold,
      });
    }

    // -----------------------------------------------------
    // STUDENT PROFILE
    // -----------------------------------------------------

    if (role === "student") {
      const studentResult = await db.query(
        `SELECT
            student_id,
            program, semester, status, batch_id,
            roll_no,
            face_registered,
            attendance_percentage
         FROM students
         WHERE student_id = $1`,
        [userId],
      );

      const student = studentResult.rows[0];
      const target = await db.query(
        `SELECT COALESCE(
          (SELECT SUM(su.threshold)::numeric / NULLIF(COUNT(*), 0)
           FROM current_student_attendances a JOIN subjects su ON su.subject_id = a.subject_id
           WHERE a.student_id = $1 AND (a.program, a.semester) =
             (SELECT program, semester FROM students WHERE student_id = $1)),
          (SELECT AVG(su.threshold) FROM enrollments e JOIN subjects su ON su.subject_id = e.subject_id
           WHERE e.student_id = $1), 0) AS value`,
        [userId],
      );

      return res.json({
        ...user,
        student_id: student?.student_id,
        program: student?.program,
        semester: student?.semester,
        status: student?.status,
        batch_id: student?.batch_id,
        roll_no: student?.roll_no,
        face_registered: student?.face_registered,
        attendance_percentage: student?.attendance_percentage ?? 0,
        attendance_target: Number(target.rows[0].value),
      });
    }

    return res.json(user);
  } catch (err) {
    console.error("GET CURRENT USER ERROR:", err);

    return res.status(500).json({
      error: "Failed to fetch user profile",
    });
  }
};

// ---------------------------------------------------------
// UPDATE PROFILE
// ---------------------------------------------------------

exports.updateProfile = async (req, res) => {
  const userId = req.user.id;
  const role = req.user.role;

  const { name, avatar, defaultMode, defaultThreshold } = req.body;

  const department =
    role === "student" ? studentDefaults.department : req.body.department;
  const institution =
    role === "student" ? studentDefaults.institution : req.body.institution;

  if (
    [name, department, institution, avatar].some(
      (value) => value != null && typeof value !== "string",
    ) ||
    (name !== undefined && !name.trim()) ||
    typeof institution !== "string" ||
    !institution.trim() ||
    (defaultThreshold !== undefined && !isThreshold(defaultThreshold)) ||
    (defaultMode !== undefined && defaultMode !== "manual")
  ) {
    return res
      .status(400)
      .json({ error: "Invalid profile fields, threshold, or attendance mode" });
  }
  const client = await db.pool.connect();

  try {
    await client.query("BEGIN");

    // -----------------------------------------------------
    // UPDATE USERS
    // -----------------------------------------------------

    const userResult = await client.query(
      `UPDATE users
       SET
         name = COALESCE($1, name),
         department = COALESCE($2, department),
         institution = COALESCE($3, institution),
         avatar = CASE
           WHEN $4::text IS NULL THEN avatar
           ELSE $4
         END
       WHERE id = $5
       RETURNING
         id,
         name,
         email,
         role,
         department,
         institution,
         avatar`,
      [
        name ?? null,
        department ?? null,
        institution.trim(),
        avatar !== undefined ? avatar : null,
        userId,
      ],
    );

    const userData = userResult.rows[0];

    if (!userData) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        error: "User not found",
      });
    }

    // -----------------------------------------------------
    // UPDATE TEACHER PREFERENCES
    // -----------------------------------------------------

    if (role === "teacher") {
      const teacherResult = await client.query(
        `UPDATE teachers
         SET
           default_mode = COALESCE($1, default_mode),
           default_threshold = COALESCE($2, default_threshold)
         WHERE teacher_id = $3`,
        [defaultMode ?? null, defaultThreshold ?? null, userId],
      );

      if (teacherResult.rowCount === 0) {
        await client.query("ROLLBACK");

        return res.status(404).json({
          error: "Teacher profile not found",
        });
      }
    }

    await client.query("COMMIT");

    return res.json(userData);
  } catch (err) {
    await client.query("ROLLBACK");

    console.error("UPDATE PROFILE ERROR:", err);

    return res.status(500).json({
      error: "Failed to update user profile",
    });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------
// UPDATE PROFILE AVATAR
// ---------------------------------------------------------

exports.updateProfileAvatar = async (req, res) => {
  try {
    if (!["teacher", "student"].includes(req.user.role)) {
      return res.status(403).json({
        error: "Only teachers and students can update profile photos",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "No profile photo provided",
      });
    }

    const avatar = buildInlineImageUrl(req.file);

    const result = await db.query(
      `UPDATE users
       SET avatar = $1
       WHERE id = $2
       RETURNING
         id,
         name,
         email,
         role,
         department,
         institution,
         avatar`,
      [avatar, req.user.id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    console.error("UPDATE PROFILE AVATAR ERROR:", err);

    return res.status(500).json({
      error: "Failed to update profile photo",
    });
  }
};

// ---------------------------------------------------------
// CHANGE PASSWORD FOR THE LOGGED-IN USER
// ---------------------------------------------------------

exports.changePassword = async (req, res) => {
  const userId = req.user.id;
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({
      error: "Current password and new password are required",
    });
  }

  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return res.status(400).json({
      error: "Passwords must be valid strings",
    });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({
      error: "New password must be at least 8 characters long",
    });
  }

  if (newPassword.length > 128) {
    return res.status(400).json({
      error: "New password must not exceed 128 characters",
    });
  }

  try {
    const result = await db.query("SELECT password FROM users WHERE id = $1", [
      userId,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    const passwordMatches = await bcrypt.compare(
      currentPassword,
      result.rows[0].password,
    );

    if (!passwordMatches) {
      return res.status(400).json({
        error: "Your current password is incorrect",
      });
    }

    const samePassword = await bcrypt.compare(
      newPassword,
      result.rows[0].password,
    );

    if (samePassword) {
      return res.status(400).json({
        error: "Your new password must differ from your current password",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await db.query("UPDATE users SET password = $1 WHERE id = $2", [
      hashedPassword,
      userId,
    ]);

    return res.json({
      message: "Password changed successfully.",
    });
  } catch (err) {
    console.error("CHANGE PASSWORD ERROR:", err);

    return res.status(500).json({
      error: "Failed to change password",
    });
  }
};
