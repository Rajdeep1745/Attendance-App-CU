import { ArrowUpRight } from "lucide-react";
import { SubjectPageHeader } from "../../../components/subjectUi/SubjectUi";
import { useContext, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import SubjectContext from "../../../context/subject/SubjectContext";
import StudentDetailsModal from "../../../components/studentDetailsModal/StudentDetailsModal";
import { TeacherStudentsSkeleton } from "../../../components/skeletons/Skeletons";
import "./TeacherStudents.css";

export default function TeacherStudents() {
  const { subjectId } = useParams();
  const { activeSubject } = useContext(SubjectContext);
  const [students, setStudents] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`${process.env.REACT_APP_BACKEND_URL}api/students/${subjectId}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data))
          throw new Error(data.error || "Unable to load the roster");
        if (!controller.signal.aborted) setStudents(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [subjectId, retry]);
  if (loading) return <TeacherStudentsSkeleton />;
  return (
    <div className="container-fluid students-page page-enter">
      <SubjectPageHeader
        title="Students"
        description={`Class roster for ${activeSubject?.name || "this subject"}.`}
      />
      {error ? (
        <div role="alert" className="alert alert-danger">
          {error}{" "}
          <button
            type="button"
            className="btn btn-outline-danger ms-2"
            onClick={() => setRetry((value) => value + 1)}
          >
            Retry
          </button>
        </div>
      ) : (
        <section
          className="card attendance-card attendance-students-card"
          aria-labelledby="roster-title"
        >
          <div className="card-body">
            <div className="students-header tw-flex-wrap">
              <div>
                <h2 id="roster-title" className="students-title">
                  Student Roster
                </h2>
                <p className="students-subtitle">
                  Accounts and enrollment are managed by your administrator.
                </p>
              </div>
              <span className="students-count">
                {students.length}{" "}
                {students.length === 1 ? "Student" : "Students"}
              </span>
            </div>
            {students.length === 0 ? (
              <p className="tw-m-0 tw-py-6 tw-text-slate-500">
                No students are enrolled. Contact your administrator.
              </p>
            ) : (
              <div
                className="premium-attendance-table tw-overflow-x-auto"
                role="region"
                aria-label="Student roster"
                tabIndex={0}
              >
                <div
                  role="table"
                  aria-label={`Students enrolled in ${activeSubject?.name || "this subject"}`}
                >
                  <div
                    role="row"
                    className="attendance-table-header tw-min-w-[760px] tw-grid-cols-[minmax(250px,1.7fr)_minmax(150px,0.9fr)_minmax(150px,0.9fr)_minmax(130px,0.8fr)]"
                  >
                    {[
                      "Student",
                      "Roll number",
                      "Subject attendance",
                      "Details",
                    ].map((heading) => (
                      <div key={heading} role="columnheader">
                        {heading}
                      </div>
                    ))}
                  </div>
                  <div role="rowgroup" className="attendance-table-body">
                    {students.map((student) => {
                      const attendance = Math.min(
                        100,
                        Math.max(0, Number(student.attendance) || 0),
                      );
                      const initials =
                        student.name
                          ?.split(/\s+/)
                          .map((part) => part[0])
                          .slice(0, 2)
                          .join("") || "?";
                      return (
                        <div
                          key={student.id}
                          role="row"
                          className="attendance-table-row tw-min-w-[760px] tw-grid-cols-[minmax(250px,1.7fr)_minmax(150px,0.9fr)_minmax(150px,0.9fr)_minmax(130px,0.8fr)]"
                        >
                          <div role="cell" className="table-student">
                            <div
                              className="table-avatar-wrap"
                              aria-hidden="true"
                            >
                              <span className="table-student-avatar tw-flex tw-items-center tw-justify-center tw-text-sm tw-font-bold tw-text-violet-700">
                                {initials}
                              </span>
                              {student.avatar && (
                                <img
                                  src={student.avatar}
                                  alt=""
                                  className="table-student-avatar tw-absolute tw-inset-0"
                                  onError={(event) =>
                                    event.currentTarget.classList.add(
                                      "tw-hidden",
                                    )
                                  }
                                />
                              )}
                            </div>
                            <div className="table-student-details">
                              <div className="table-student-name">
                                {student.name}
                              </div>
                              <div className="table-student-roll">
                                {student.roll || "—"}
                              </div>
                            </div>
                          </div>
                          <div
                            role="cell"
                            className="tw-text-sm tw-text-slate-500 tw-tabular-nums"
                          >
                            {student.roll || "—"}
                          </div>
                          <div role="cell">
                            <span className="table-subject-percentage">
                              {attendance}%
                            </span>
                          </div>
                          <div role="cell">
                            <button
                              type="button"
                              className="tw-inline-flex tw-min-h-11 tw-items-center tw-gap-2 tw-rounded-lg tw-border tw-border-solid tw-border-violet-200 tw-bg-white tw-px-3 tw-py-2 tw-text-sm tw-font-semibold tw-text-violet-700 tw-transition-colors hover:tw-border-violet-300 hover:tw-bg-violet-50 focus-visible:tw-outline-violet-600"
                              onClick={() => setSelectedStudent(student)}
                            >
                              View
                              <span className="tw-sr-only">
                                {" "}
                                {student.name}
                              </span>
                              <ArrowUpRight size={16} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
      <StudentDetailsModal
        isOpen={Boolean(selectedStudent)}
        student={selectedStudent}
        onClose={() => setSelectedStudent(null)}
      />
    </div>
  );
}
