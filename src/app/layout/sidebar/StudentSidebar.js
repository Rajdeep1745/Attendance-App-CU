import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import "./Sidebar.css";

const API_BASE = process.env.REACT_APP_BACKEND_URL;

const studentRequest = async (path, options = {}) => {
  const token = localStorage.getItem("token");

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.error || "Request failed");
  }

  return data;
};

const StudentSidebar = ({ isOpen }) => {
  const { userId, subjectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);

  /*
   * Current page:
   *
   * /user/subject/dashboard   -> dashboard
   * /user/subject/attendance  -> attendance
   * /user/subject/students    -> students
   * /user/subject/reports     -> reports
   */
  const currentPage = location.pathname.split("/")[3] || "dashboard";

  /*
   * -------------------------------------------------------
   * LOAD STUDENT'S ENROLLED SUBJECTS
   * -------------------------------------------------------
   *
   * The backend determines membership from:
   *
   * enrollments.student_id = logged-in user
   *
   * No batch code is involved.
   */
  useEffect(() => {
    let ignore = false;

    const loadSubjects = async () => {
      setLoading(true);

      try {
        const data = await studentRequest("api/subject/student");

        if (ignore) return;

        const normalizedSubjects = Array.isArray(data)
          ? data.map((subject) => ({
              ...subject,
              subjectId: String(subject.subjectId),
              name: subject.name || "Subject",
            }))
          : [];

        setSubjects(normalizedSubjects);
      } catch (error) {
        console.error("Failed to load enrolled subjects:", error);

        if (!ignore) {
          setSubjects([]);
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    };

    loadSubjects();

    return () => {
      ignore = true;
    };
  }, []);

  /*
   * -------------------------------------------------------
   * AUTOMATIC SUBJECT SELECTION
   * -------------------------------------------------------
   *
   * If the student visits /:userId without a subject,
   * automatically open the first enrolled subject.
   *
   * If a stored subject exists and is still enrolled,
   * restore it.
   */
  useEffect(() => {
    if (loading || !userId || location.pathname.endsWith("/history")) return;

    if (subjects.length === 0) {
      if (subjectId) {
        navigate(`/${userId}`, { replace: true });
      }

      return;
    }

    const isCurrentSubjectValid = subjects.some(
      (subject) => subject.subjectId === String(subjectId),
    );

    if (!subjectId || !isCurrentSubjectValid) {
      const storedSubjectId = localStorage.getItem("lastActiveSubjectId");

      const preferredSubject =
        subjects.find(
          (subject) => subject.subjectId === String(storedSubjectId),
        ) || subjects[0];

      localStorage.setItem("lastActiveSubjectId", preferredSubject.subjectId);

      navigate(`/${userId}/${preferredSubject.subjectId}/${currentPage}`, {
        replace: true,
      });
    }
  }, [
    loading,
    subjects,
    subjectId,
    userId,
    currentPage,
    navigate,
    location.pathname,
  ]);

  /*
   * -------------------------------------------------------
   * HANDLE SUBJECT SELECTION
   * -------------------------------------------------------
   */
  const handleSubjectSelect = (selectedSubjectId) => {
    localStorage.setItem("lastActiveSubjectId", selectedSubjectId);

    navigate(`/${userId}/${selectedSubjectId}/${currentPage}`);
  };

  return (
    <aside
      className={`sidebar student-sidebar ${isOpen ? "open" : "closed [&.sidebar.closed]:tw-shadow-none"}`}
    >
      <div className="sidebar-content">
        <button
          className="tw-mb-5 tw-min-h-11 tw-w-full tw-rounded-lg tw-border-0 tw-bg-violet-100 tw-p-3 tw-text-left tw-font-semibold tw-text-violet-800"
          onClick={() => navigate(`/${userId}/history`)}
        >
          Semester history
        </button>
        <h6 className="fw-bold mb-1">My Subjects</h6>

        <p className="sidebar-subtitle mb-0">Select a subject to continue</p>

        <div className="list-group list-group-flush mt-3">
          {loading ? (
            <div className="sidebar-empty-state text-muted">
              <span className="spinner-border spinner-border-sm me-2"></span>
              Loading your subjects...
            </div>
          ) : subjects.length === 0 ? (
            <div className="sidebar-empty-state">
              <strong>No enrolled subjects</strong>

              <small>You are not currently enrolled in any subjects.</small>
            </div>
          ) : (
            subjects.map((subject) => {
              const isActive = String(subject.subjectId) === String(subjectId);

              return (
                <div
                  key={subject.subjectId}
                  className={`list-group-item batch-item batch-card text-start ${
                    isActive ? "active" : ""
                  }`}
                  onClick={() => handleSubjectSelect(subject.subjectId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      handleSubjectSelect(subject.subjectId);
                    }
                  }}
                >
                  <div className="batch-card-main">
                    <div className="batch-name">{subject.name}</div>

                    <small className="text-muted d-block mt-1">
                      {subject.teacher
                        ? `Teacher: ${subject.teacher}`
                        : `Teacher: Not Assigned`}
                    </small>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
};

export default StudentSidebar;
