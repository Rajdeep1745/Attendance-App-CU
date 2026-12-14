const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const roleMiddleware = require("../middleware/roleMiddleware");

const {
  login,

  getStudents,
  getStudent,
  updateStudent,
  deleteStudent,

  getTeachers,
  updateTeacher,
  importTeachers,
  exportTeachers,
  deleteTeacher,

  getSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  removeTeacherFromSubject,

  getSubjectStudents,
  enrollStudent,
  removeStudentFromSubject,
  importStudents,
  exportStudents,
} = require("../controllers/adminController");

// =========================================================
// ADMIN LOGIN
// =========================================================

router.post("/login", require("../middleware/loginThrottle"), login);

// =========================================================
// ADMIN STUDENT MANAGEMENT
// =========================================================

router.get("/students", authMiddleware, roleMiddleware("admin"), getStudents);

router.post(
  "/students/import",
  authMiddleware,
  roleMiddleware("admin"),
  importStudents,
);
router.get(
  "/students/export",
  authMiddleware,
  roleMiddleware("admin"),
  exportStudents,
);

router.get(
  "/students/:studentId",
  authMiddleware,
  roleMiddleware("admin"),
  getStudent,
);

router.patch(
  "/students/:studentId",
  authMiddleware,
  roleMiddleware("admin"),
  updateStudent,
);

router.delete(
  "/students/:studentId",
  authMiddleware,
  roleMiddleware("admin"),
  deleteStudent,
);

// =========================================================
// TEACHERS
// =========================================================

router.get("/teachers", authMiddleware, roleMiddleware("admin"), getTeachers);

router.post(
  "/teachers/import",
  authMiddleware,
  roleMiddleware("admin"),
  importTeachers,
);

router.get(
  "/teachers/export",
  authMiddleware,
  roleMiddleware("admin"),
  exportTeachers,
);

router.delete(
  "/teachers/:teacherId",
  authMiddleware,
  roleMiddleware("admin"),
  deleteTeacher,
);

router.patch(
  "/teachers/:teacherId",
  authMiddleware,
  roleMiddleware("admin"),
  updateTeacher,
);

// =========================================================
// SUBJECTS
// =========================================================

router.get("/subjects", authMiddleware, roleMiddleware("admin"), getSubjects);
router.post(
  "/subjects",
  authMiddleware,
  roleMiddleware("admin"),
  createSubject,
);
router.patch(
  "/subjects/:subjectId",
  authMiddleware,
  roleMiddleware("admin"),
  updateSubject,
);
router.delete(
  "/subjects/:subjectId",
  authMiddleware,
  roleMiddleware("admin"),
  deleteSubject,
);

// =========================================================
// SUBJECT → TEACHER
// =========================================================

router.patch(
  "/subjects/:subjectId/teacher",
  authMiddleware,
  roleMiddleware("admin"),
  require("../controllers/progressionController").setTeachingTeam,
);

router.delete(
  "/subjects/:subjectId/teacher",
  authMiddleware,
  roleMiddleware("admin"),
  removeTeacherFromSubject,
);

// =========================================================
// SUBJECT → STUDENTS
// =========================================================

router.get(
  "/subjects/:subjectId/students",
  authMiddleware,
  roleMiddleware("admin"),
  getSubjectStudents,
);

// =========================================================
// ENROLL STUDENT
// =========================================================

router.post(
  "/subjects/:subjectId/students",
  authMiddleware,
  roleMiddleware("admin"),
  enrollStudent,
);

// =========================================================
// REMOVE STUDENT
// =========================================================

router.delete(
  "/subjects/:subjectId/students/:studentId",
  authMiddleware,
  roleMiddleware("admin"),
  removeStudentFromSubject,
);

const progression = require("../controllers/progressionController");
router.get(
  "/progression",
  authMiddleware,
  roleMiddleware("admin"),
  progression.getState,
);
router.patch(
  "/progression",
  authMiddleware,
  roleMiddleware("admin"),
  progression.setParity,
);
router.post(
  "/batches",
  authMiddleware,
  roleMiddleware("admin"),
  progression.createBatch,
);
router.get(
  "/batches/:batchId",
  authMiddleware,
  roleMiddleware("admin"),
  progression.getBatch,
);
router.patch(
  "/batches/:batchId",
  authMiddleware,
  roleMiddleware("admin"),
  progression.editBatch,
);
router.post(
  "/upgrade",
  authMiddleware,
  roleMiddleware("admin"),
  progression.upgrade,
);
router.patch(
  "/subjects/:subjectId/assistant",
  authMiddleware,
  roleMiddleware("admin"),
  progression.setAssistant,
);
const programmes = require("../controllers/programmeController");
router.get(
  "/programmes",
  authMiddleware,
  roleMiddleware("admin"),
  programmes.list,
);
router.post(
  "/programmes",
  authMiddleware,
  roleMiddleware("admin"),
  programmes.save,
);
router.patch(
  "/programmes/:program",
  authMiddleware,
  roleMiddleware("admin"),
  programmes.save,
);
router.delete(
  "/batches/:batchId",
  authMiddleware,
  roleMiddleware("admin"),
  progression.deleteBatch,
);
router.delete(
  "/programmes/:program",
  authMiddleware,
  roleMiddleware("admin"),
  programmes.remove,
);
module.exports = router;
