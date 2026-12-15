import {
  SubjectPageHeader,
  SubjectStatCard,
} from "../../../components/subjectUi/SubjectUi";
import { useCallback, useContext, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import SubjectContext from "../../../context/subject/SubjectContext";
import AlertContext from "../../../context/alert/AlertContext";
import ManualAttendancePanel from "../../../components/manualAttendance/ManualAttendancePanel";
import { TeacherDashboardSkeleton } from "../../../components/skeletons/Skeletons";
import useSingleFlight from "../../../hooks/useSingleFlight";
import "./TeacherDashboard.css";

export default function TeacherDashboard() {
  const { subjectId } = useParams();
  const { activeSubject, fetchSubjectById } = useContext(SubjectContext);
  const { showAlert } = useContext(AlertContext);
  const [students, setStudents] = useState([]);
  const [average, setAverage] = useState(0);
  const [threshold, setThreshold] = useState(75);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(
    async (signal, background = false) => {
      if (!background) setLoading(true);
      setError("");
      try {
        const headers = {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        };
        const results = await Promise.all(
          ["stats", "students"].map(async (resource) => {
            const path =
              resource === "stats"
                ? `api/attendance/${subjectId}/stats`
                : `api/students/${subjectId}`;
            const response = await fetch(
              `${process.env.REACT_APP_BACKEND_URL}${path}`,
              { headers, signal },
            );
            const data = await response.json();
            if (!response.ok)
              throw new Error(data.error || "Unable to load attendance");
            return data;
          }),
        );
        if (signal?.aborted) return;
        setAverage(Number(results[0].avgAttendance ?? 0));
        setStudents(results[1]);
      } catch (error) {
        if (!signal?.aborted) setError(error.message);
      } finally {
        if (!background && !signal?.aborted) setLoading(false);
      }
    },
    [subjectId],
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    setThreshold(Number(activeSubject?.threshold ?? 75));
  }, [activeSubject]);
  const saveThreshold = useSingleFlight(async () => {
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100) {
      setError("Threshold must be an integer between 0 and 100");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(
        `${process.env.REACT_APP_BACKEND_URL}api/subject/${subjectId}/threshold`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify({ threshold }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to save threshold");
      await fetchSubjectById(subjectId);
      setError("");
      showAlert("Saved", "Threshold updated", "success");
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  });
  if (loading) return <TeacherDashboardSkeleton />;
  return (
    <div className="container-fluid dashboard page-enter">
      <SubjectPageHeader
        title={activeSubject?.name || "Dashboard"}
        description="Take manual attendance and review your subject."
      />
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}{" "}
          <button
            type="button"
            className="btn btn-outline-danger ms-2"
            onClick={() => load()}
          >
            Retry
          </button>
        </div>
      )}
      <div className="tw-mb-6 tw-grid tw-grid-cols-1 tw-gap-6 xl:tw-grid-cols-3">
        <SubjectStatCard
          label="Enrolled students"
          value={students.length}
          description="Students in this subject"
        />
        <SubjectStatCard
          label="Average attendance"
          value={`${average}%`}
          description="Across recorded attendance days"
        />
        <section className="card reports-card h-100">
          <div className="card-body">
            <div className="tw-mb-3">
              <label htmlFor="subject-threshold" className="report-kpi-label">
                Attendance threshold
              </label>
            </div>
            <div className="tw-flex tw-items-center tw-gap-3">
              <div className="tw-relative tw-w-24 tw-shrink-0">
                <input
                  id="subject-threshold"
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  className="tw-h-11 tw-w-full tw-rounded-lg tw-border tw-border-solid tw-border-slate-300 tw-bg-white tw-px-3 tw-pr-7 tw-text-base tw-text-slate-900 focus:tw-outline-violet-600"
                  value={threshold}
                  onChange={(event) => setThreshold(Number(event.target.value))}
                />
                <span className="tw-pointer-events-none tw-absolute tw-right-3 tw-top-3 tw-text-sm tw-text-slate-500">
                  %
                </span>
              </div>
              <button
                type="button"
                className="tw-min-h-11 tw-flex-1 tw-rounded-lg tw-border-0 tw-bg-violet-600 tw-px-3 tw-py-2 tw-text-sm tw-font-semibold tw-text-white hover:tw-bg-violet-700 focus-visible:tw-outline-violet-600 disabled:tw-cursor-not-allowed disabled:tw-opacity-50"
                disabled={
                  saving || threshold === Number(activeSubject?.threshold)
                }
                onClick={saveThreshold}
              >
                {saving ? "Saving..." : "Save threshold"}
              </button>
            </div>
            <p className="tw-mb-0 tw-mt-3 tw-text-sm tw-text-slate-500">
              Minimum required attendance
            </p>
          </div>
        </section>
      </div>
      <section className="card reports-card">
        <div className="card-body">
          <h2 className="card-title">Manual attendance</h2>
          <p className="text-muted">
            One attendance record per subject per day.
          </p>
          <ManualAttendancePanel
            key={subjectId}
            subjectId={subjectId}
            students={students}
            showAlert={showAlert}
            onSaved={() => load(undefined, true)}
          />
        </div>
      </section>
    </div>
  );
}
