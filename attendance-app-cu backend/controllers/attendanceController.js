const db = require("../config/db");
const { recognizeFaces } = require("../utils/faceService");
const { isDate } = require("../utils/validation");
const { requireAttendanceMonth } = require("../services/academicTermService");

exports.getAttendanceRules = async (req, res, next) => {
  try {
    const {
      rows: [term],
    } = await db.query(
      `SELECT cycle.revision,
      CASE WHEN term.requires_upgrade THEN NULL
        ELSE TO_CHAR(term.start_month, 'YYYY-MM-DD') END AS start_date
      FROM academic_settings cycle JOIN academic_terms term ON term.revision=cycle.revision
      WHERE can_teach($1,$2)`,
      [req.params.subjectId, req.user.id],
    );
    if (!term) return res.status(403).json({ error: "Access denied" });
    res.set("Cache-Control", "no-store");
    res.json(term);
  } catch (error) {
    next(error);
  }
};

const ensureTeacherSubjectAccess = async (subjectId, teacherId) => {
  const result = await db.query(
    `SELECT 1
     FROM subjects
     WHERE subject_id = $1
       AND can_teach(subject_id, $2)
     LIMIT 1`,
    [subjectId, teacherId],
  );

  return result.rows.length > 0;
};

const getStudentRecordByStudentId = async (studentId) => {
  const result = await db.query(
    `SELECT
        roll_no,
        attendance_percentage,
        face_registered
     FROM students
     WHERE student_id = $1`,
    [studentId],
  );

  return result.rows[0] || null;
};

// Recalculate current-semester attendance while retaining earlier dated records.
async function recalcStudentOverallAttendance(studentId) {
  const { rows } = await db.query(
    `SELECT
        COUNT(*)::int AS total_classes,
        COUNT(*) FILTER (
          WHERE present = true
        )::int AS attended_classes
     FROM current_student_attendances a
     JOIN students s ON s.student_id = a.student_id
     WHERE a.student_id = $1 AND a.program = s.program AND a.semester = s.semester`,
    [studentId],
  );

  const totalClasses = rows[0]?.total_classes || 0;
  const attendedClasses = rows[0]?.attended_classes || 0;

  const percentage =
    totalClasses === 0
      ? 0
      : Number(((attendedClasses / totalClasses) * 100).toFixed(1));

  await db.query(
    `UPDATE students
     SET attendance_percentage = $1
     WHERE student_id = $2`,
    [percentage, studentId],
  );

  return percentage;
}

function normalizeFaceEmbedding(rawEmbedding) {
  let embedding = rawEmbedding;

  if (typeof embedding === "string") {
    try {
      embedding = JSON.parse(embedding);
    } catch {
      return null;
    }
  }

  if (!Array.isArray(embedding) || embedding.length === 0) {
    return null;
  }

  const numericEmbedding = embedding.map((value) => Number(value));

  return numericEmbedding.every(Number.isFinite) ? numericEmbedding : null;
}

// function getStudentFaceEmbedding(studentRow) {
//   const faceData = studentRow?.student_face_data;

//   const rawEmbedding = Array.isArray(faceData)
//     ? faceData[0]?.embedding
//     : faceData?.embedding;

//   return normalizeFaceEmbedding(rawEmbedding);
// }

// Recalculate subject attendance for one date
async function recalcSubjectDate(subjectId, date) {
  const { rows } = await db.query(
    `SELECT present
     FROM current_student_attendances
     WHERE subject_id = $1
       AND date = $2`,
    [subjectId, date],
  );

  if (rows.length === 0) {
    return;
  }

  const presentCount = rows.filter((row) => row.present === true).length;

  const totalStudents = rows.length;

  const percentage = Math.round((presentCount / totalStudents) * 100);

  await db.query(
    `INSERT INTO subject_attendances (
       subject_id,
       date,
       attendance_percentage,
       presences
     )
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (subject_id, date)
     DO UPDATE SET
       attendance_percentage = EXCLUDED.attendance_percentage,
       presences = EXCLUDED.presences`,
    [subjectId, date, percentage, presentCount],
  );
}

const formatRecordedTime = (value) => {
  if (!value) return "-";

  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(value));
};

// GET ATTENDANCE STATS
exports.getAttendanceStats = async (req, res) => {
  const { subjectId } = req.params;
  const teacherId = req.user.id;

  try {
    const hasAccess = await ensureTeacherSubjectAccess(subjectId, teacherId);

    if (!hasAccess) {
      return res.status(403).json({ error: "Access denied" });
    }

    const { rows } = await db.query(
      `SELECT attendance_percentage, date::text AS date
       FROM current_term_subject_attendances
       WHERE subject_id = $1
       ORDER BY date ASC`,
      [subjectId],
    );

    if (rows.length === 0) {
      return res.json({
        totalClasses: 0,
        avgAttendance: 0,
        bestAttendance: {
          percentage: 0,
          date: null,
        },
        worstAttendance: {
          percentage: 0,
          date: null,
        },
      });
    }

    const totalClasses = rows.length;

    const avgAttendance = (
      rows.reduce(
        (sum, row) => sum + Number(row.attendance_percentage || 0),
        0,
      ) / totalClasses
    ).toFixed(1);

    let best = rows[0];
    let worst = rows[0];

    rows.forEach((row) => {
      const attendance = Number(row.attendance_percentage || 0);

      if (attendance > Number(best.attendance_percentage || 0)) {
        best = row;
      }

      if (attendance < Number(worst.attendance_percentage || 0)) {
        worst = row;
      }
    });

    return res.json({
      totalClasses,
      avgAttendance,
      bestAttendance: {
        percentage: Number(best.attendance_percentage || 0),
        date: best.date,
      },
      worstAttendance: {
        percentage: Number(worst.attendance_percentage || 0),
        date: worst.date,
      },
    });
  } catch (err) {
    console.error("GET ATTENDANCE STATS ERROR:", err);

    return res.status(500).json({
      error: err.message,
    });
  }
};

// GET WEEKLY ATTENDANCE GRAPH
exports.getAttendanceGraph = async (req, res) => {
  const { subjectId } = req.params;
  const teacherId = req.user.id;

  try {
    const hasAccess = await ensureTeacherSubjectAccess(subjectId, teacherId);

    if (!hasAccess) {
      return res.status(403).json({ error: "Access denied" });
    }

    const { rows } = await db.query(
      `SELECT attendance_percentage, date::text AS date
       FROM current_term_subject_attendances
       WHERE subject_id = $1
       ORDER BY date ASC`,
      [subjectId],
    );

    return res.json(rows);
  } catch (err) {
    console.error("GET ATTENDANCE GRAPH ERROR:", err);

    return res.status(500).json({
      error: err.message,
    });
  }
};

// ============================================================
// GET DAILY ATTENDANCE FOR A SUBJECT ON A SPECIFIC DATE
// ============================================================

exports.getDailyAttendance = async (req, res) => {
  const { subjectId } = req.params;
  const { date } = req.query;
  const teacherId = req.user.id;

  if (!isDate(date)) {
    return res.status(400).json({
      error: "A valid YYYY-MM-DD date is required",
    });
  }

  try {
    // --------------------------------------------------------
    // 1. Verify teacher owns this subject
    // --------------------------------------------------------

    const hasAccess = await ensureTeacherSubjectAccess(subjectId, teacherId);

    if (!hasAccess) {
      return res.status(403).json({
        error: "Access denied",
      });
    }

    // --------------------------------------------------------
    // 2. Get enrolled students
    //
    // subject_percentage:
    //     Attendance specifically for the selected subject.
    //
    // overall_percentage:
    //     Attendance across ALL subjects for that student.
    // --------------------------------------------------------

    const { rows } = await db.query(
      `
      SELECT
        s.student_id,
        s.roll_no,
        u.name,
        u.avatar,

        /* -----------------------------------------------
         * SELECTED SUBJECT ATTENDANCE
         * --------------------------------------------- */

        COALESCE(
          ROUND(
            100.0 *
            (
              SELECT COUNT(*)
              FROM current_student_attendances spa
              WHERE spa.student_id = s.student_id AND spa.program = s.program AND spa.semester = s.semester
                AND spa.subject_id = $1
                AND spa.present = TRUE
            )
            /
            NULLIF(
              (
                SELECT COUNT(*)
                FROM current_student_attendances spa
                WHERE spa.student_id = s.student_id AND spa.program = s.program AND spa.semester = s.semester
                  AND spa.subject_id = $1
              ),
              0
            )
          ),
          0
        )::numeric AS subject_percentage,

        /* -----------------------------------------------
         * OVERALL ATTENDANCE
         *
         * Calculated across subjects in the current semester.
         * --------------------------------------------- */

        COALESCE(
          ROUND(
            100.0 *
            (
              SELECT COUNT(*)
              FROM current_student_attendances soa
              WHERE soa.student_id = s.student_id AND soa.program = s.program AND soa.semester = s.semester
                AND soa.present = TRUE
            )
            /
            NULLIF(
              (
                SELECT COUNT(*)
                FROM current_student_attendances soa
                WHERE soa.student_id = s.student_id AND soa.program = s.program AND soa.semester = s.semester
              ),
              0
            )
          ),
          0
        )::numeric AS overall_percentage,

        /* -----------------------------------------------
         * ATTENDANCE FOR SELECTED DATE
         * --------------------------------------------- */

        sa.present

      FROM current_term_enrollments e

      JOIN students s
        ON s.student_id = e.student_id

      JOIN users u
        ON u.id = s.student_id

      LEFT JOIN current_student_attendances sa
        ON sa.student_id = s.student_id
        AND sa.subject_id = e.subject_id
        AND sa.date = $2
        AND sa.program = s.program AND sa.semester = s.semester

      WHERE e.subject_id = $1
        AND s.term_revision=(SELECT revision FROM academic_settings)

      ORDER BY s.roll_no ASC
      `,
      [subjectId, date],
    );

    // --------------------------------------------------------
    // 3. Format response for frontend
    // --------------------------------------------------------

    const formatted = rows.map((row) => ({
      studentId: row.student_id,

      name: row.name,

      avatar: row.avatar,

      roll: row.roll_no,

      // Selected subject attendance
      subjectPercentage: Number(row.subject_percentage || 0),

      // Overall attendance across all subjects
      overallPercentage: Number(row.overall_percentage || 0),

      // Selected date
      present: row.present === null ? null : Boolean(row.present),
    }));

    return res.json(formatted);
  } catch (err) {
    console.error("GET DAILY ATTENDANCE ERROR:", err);

    return res.status(500).json({
      error: err.message,
    });
  }
};

// GET FREQUENT ABSENTEES
exports.getFrequentAbsentees = async (req, res) => {
  const { subjectId } = req.params;
  const teacherId = req.user.id;

  try {
    // 1. Verify that the logged-in teacher owns this subject
    const hasAccess = await ensureTeacherSubjectAccess(subjectId, teacherId);

    if (!hasAccess) {
      return res.status(403).json({
        error: "Access denied",
      });
    }

    // 2. Find students who were absent and count
    //    how many times each student was absent.
    const { rows } = await db.query(
      `SELECT
          sa.student_id AS id,
          u.name,
          COUNT(*)::int AS absences
       FROM current_student_attendances sa
       JOIN students s
         ON s.student_id = sa.student_id
       JOIN users u
         ON u.id = s.student_id
       WHERE sa.subject_id = $1
         AND sa.present = false AND sa.program = s.program AND sa.semester = s.semester AND s.status = 'active'
       GROUP BY
          sa.student_id,
          u.name
       ORDER BY
          absences DESC,
          u.name ASC`,
      [subjectId],
    );

    return res.json(rows);
  } catch (err) {
    console.error("GET FREQUENT ABSENTEES ERROR:", err);

    return res.status(500).json({
      error: err.message,
    });
  }
};

// GET STUDENT ATTENDANCE BY DATE
exports.getStudentAttendanceByDate = async (req, res) => {
  const { date } = req.query;
  const studentId = req.user.id;

  if (!isDate(date)) {
    return res
      .status(400)
      .json({ error: "A valid YYYY-MM-DD date is required" });
  }

  try {
    const student = await getStudentRecordByStudentId(studentId);

    if (!student) {
      return res.json([]);
    }

    // Subjects joined by the student
    const { rows: joinedSubjects } = await db.query(
      `SELECT subject_id
        FROM current_term_enrollments
        WHERE student_id = $1
        ORDER BY subject_id`,
      [studentId],
    );

    // Attendance for the requested date
    const { rows: attendanceRows } = await db.query(
      `SELECT
          subject_id,
          present,
          created_at
       FROM current_student_attendances
       WHERE student_id = $1
         AND date = $2
         AND (program, semester) = (SELECT program, semester FROM students WHERE student_id = $1)`,
      [studentId, date],
    );

    const attendanceMap = new Map(
      attendanceRows.map((row) => [row.subject_id, row]),
    );

    res.json(
      joinedSubjects.map((row) => {
        const attendance = attendanceMap.get(row.subject_id);

        return {
          subjectId: row.subject_id,
          status: attendance
            ? attendance.present
              ? "Present"
              : "Absent"
            : "No Class",
          recordedAt: attendance?.created_at
            ? formatRecordedTime(attendance.created_at)
            : "-",
        };
      }),
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// async function recalcStudentPercentages(subjectId) {
//   const { data: records, error } = await supabase
//     .from("student_attendances")
//     .select("student_id, present")
//     .eq("subject_id", subjectId);

//   if (error || !records || records.length === 0) return;

//   // Group totals by student
//   const totals = {};
//   for (const row of records) {
//     if (!totals[row.student_id]) {
//       totals[row.student_id] = { total: 0, present: 0 };
//     }
//     totals[row.student_id].total++;
//     if (row.present) totals[row.student_id].present++;
//   }

//   // Update each student's cached attendance_percentage
//   await Promise.all(
//     Object.entries(totals).map(([studentId, counts]) => {
//       const pct = Math.round((counts.present / counts.total) * 100);

//       return supabase
//         .from("students")
//         .update({
//           attendance_percentage: pct,
//         })
//         .eq("student_id", studentId);
//     }),
//   );
// }

exports.markAttendanceByFace = async (req, res) => {
  const { subjectId } = req.params;
  const { date } = req.body;
  const teacherId = req.user.id;
  const files = req.files;

  if (!Array.isArray(files) || files.length === 0) {
    return res.status(400).json({
      error: "At least one classroom image is required",
    });
  }

  if (files.length > 8) {
    return res.status(400).json({
      error: "A maximum of 8 classroom images is allowed",
    });
  }

  if (!isDate(date)) {
    return res.status(400).json({
      error: "A valid YYYY-MM-DD date is required",
    });
  }

  try {
    // ----------------------------------------------------------
    // 1. Verify teacher access
    // ----------------------------------------------------------

    const hasAccess = await ensureTeacherSubjectAccess(subjectId, teacherId);

    if (!hasAccess) {
      return res.status(404).json({
        error: "Subject not found",
      });
    }
    await requireAttendanceMonth(db, date);

    // ----------------------------------------------------------
    // 2. Load enrolled students + ALL face templates
    // ----------------------------------------------------------

    const { rows: enrolled } = await db.query(
      `SELECT
            e.student_id,
            s.face_registered,
            sfd.sample_index,
            sfd.embedding
         FROM current_term_enrollments e
         JOIN students s
           ON s.student_id = e.student_id
         LEFT JOIN student_face_data sfd
           ON sfd.student_id = s.student_id
         WHERE e.subject_id = $1
           AND s.term_revision=(SELECT revision FROM academic_settings)
         ORDER BY
           e.student_id,
           sfd.sample_index ASC NULLS LAST`,
      [subjectId],
    );

    if (enrolled.length === 0) {
      return res.status(400).json({
        error: "No students are enrolled in this subject",
      });
    }

    // ----------------------------------------------------------
    // 3. Group registration embeddings by student
    // ----------------------------------------------------------

    const studentMap = new Map();

    for (const row of enrolled) {
      if (!studentMap.has(row.student_id)) {
        studentMap.set(row.student_id, {
          id: row.student_id,
          embeddings: [],
        });
      }

      const embedding = normalizeFaceEmbedding(row.embedding);

      if (embedding) {
        studentMap.get(row.student_id).embeddings.push(embedding);
      }
    }

    // Unique enrolled students.
    const allStudentIds = Array.from(studentMap.keys());

    // Only students with at least one usable
    // registered face template.
    const studentsWithFaces = Array.from(studentMap.values()).filter(
      (student) => student.embeddings.length > 0,
    );

    // ----------------------------------------------------------
    // 4. Run recognition on ALL classroom images
    // ----------------------------------------------------------

    let recognized = [];

    if (studentsWithFaces.length > 0) {
      try {
        const result = await recognizeFaces(
          files.map((file) => file.buffer),

          files.map((file) => file.mimetype),

          studentsWithFaces,

          0.5,
        );

        recognized = Array.isArray(result.recognized) ? result.recognized : [];
      } catch (err) {
        console.error(
          "[attendanceController] recognizeFaces error:",
          err.response?.data || err.message,
        );

        return res.status(503).json({
          error:
            "Face recognition service unavailable. Is the Python service running on port 5001?",
        });
      }
    }

    // ----------------------------------------------------------
    // 5. Unique recognized students
    // ----------------------------------------------------------

    const recognizedSet = new Set(recognized.map((row) => row.id));

    // ----------------------------------------------------------
    // 6. Mark PRESENT if recognized in ANY image
    // ----------------------------------------------------------

    const attendanceRows = allStudentIds.map((studentId) => ({
      student_id: studentId,

      subject_id: subjectId,

      date,

      present: recognizedSet.has(studentId),
    }));

    // ----------------------------------------------------------
    // 7. Save attendance
    // ----------------------------------------------------------

    for (const row of attendanceRows) {
      await db.query(
        `INSERT INTO student_attendances (
           student_id,
           subject_id,
           date,
           present
         )
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (
           student_id,
           subject_id,
           date
         )
         DO UPDATE SET
           present =
             EXCLUDED.present`,
        [row.student_id, row.subject_id, row.date, row.present],
      );
    }

    // ----------------------------------------------------------
    // 8. Recalculate subject attendance
    // ----------------------------------------------------------

    await recalcSubjectDate(subjectId, date);

    // ----------------------------------------------------------
    // 8A. Recalculate overall student attendance
    // ----------------------------------------------------------

    for (const studentId of allStudentIds) {
      await recalcStudentOverallAttendance(studentId);
    }

    // ----------------------------------------------------------
    // 9. Face-registration status
    // ----------------------------------------------------------

    const faceStudentIds = new Set(
      studentsWithFaces.map((student) => student.id),
    );

    const unregisteredCount = allStudentIds.filter(
      (studentId) => !faceStudentIds.has(studentId),
    ).length;

    const presentCount = attendanceRows.filter((row) => row.present).length;

    // ----------------------------------------------------------
    // 10. Return recognition evidence
    // ----------------------------------------------------------

    return res.json({
      message: "Attendance marked",

      present_count: presentCount,

      total_count: allStudentIds.length,

      unregistered_count: unregisteredCount,

      images_processed: files.length,

      recognized_count: recognized.length,

      recognized,

      attendance: attendanceRows.map((row) => {
        const match = recognized.find((item) => item.id === row.student_id);

        return {
          student_id: row.student_id,

          present: row.present,

          auto_recognized: recognizedSet.has(row.student_id),

          has_face: faceStudentIds.has(row.student_id),

          similarity: match?.similarity ?? null,

          observations: match?.observations ?? 0,

          image_indices: match?.image_indices ?? [],
        };
      }),
    });
  } catch (err) {
    console.error("MARK ATTENDANCE BY FACE ERROR:", err);

    return res
      .status(err.statusCode || (err.code === "23514" ? 400 : 500))
      .json({
        error: err.message,
      });
  }
};

const { saveAttendance } = require("../services/attendanceService");

const saveHandler = (complete) => async (req, res, next) => {
  try {
    const { date, attendance, overrides, termRevision } = req.body || {};
    const percentage = await saveAttendance({
      subjectId: req.params.subjectId,
      teacherId: req.user.id,
      date,
      records: complete ? attendance : overrides,
      complete,
      termRevision,
    });
    return res.json({
      message: complete ? "Attendance saved" : "Overrides saved",
      percentage,
    });
  } catch (error) {
    next(error);
  }
};
exports.overrideAttendance = saveHandler(false);
exports.markManualAttendance = saveHandler(true);
