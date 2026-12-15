import useRecordedClassDates from "../../hooks/useRecordedClassDates";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  attendanceScope,
  readAttendanceDraft,
  saveAttendanceDraft,
  clearAttendanceDraft,
  fetchAttendanceRules,
} from "../../utils/attendanceDrafts";
import PremiumDatePicker from "../premiumDatePicker/PremiumDatePicker";
import useSingleFlight from "../../hooks/useSingleFlight";
import "./ManualAttendancePanel.css";

const formatLocalDate = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};
const EMPTY_ROSTER = [];

const ManualAttendancePanel = ({
  subjectId,
  students = EMPTY_ROSTER,
  onSaved,
  showAlert,
}) => {
  const today = formatLocalDate();
  const scope = useMemo(() => attendanceScope(subjectId), [subjectId]);
  const classDates = useRecordedClassDates(subjectId);
  const [date, setDate] = useState(today);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [roster, setRoster] = useState(students);
  const [rules, setRules] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [hasDraft, setHasDraft] = useState(false);
  const [loadedFor, setLoadedFor] = useState("");
  const [attempt, setAttempt] = useState(0);
  const previousScope = useRef(null);
  const context = `${scope}:${date}`;
  const boundaryError = !rules?.start_date
    ? "The admin must save the semester start month before attendance can be submitted."
    : date < rules.start_date
      ? `Attendance cannot be before ${rules.start_date}.`
      : "";
  const canEdit = Boolean(
    scope &&
    loadedFor === context &&
    rules &&
    !boundaryError &&
    !loading &&
    !saving,
  );

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError("");
    setLoadedFor("");
    const load = async () => {
      let draft = null;
      try {
        if (!scope)
          throw new Error("Sign in again to recover attendance drafts.");
        const firstLoad = previousScope.current !== scope;
        previousScope.current = scope;
        draft = readAttendanceDraft(scope, firstLoad ? undefined : date);
        if (firstLoad && draft && draft.date !== date) {
          setDate(draft.date);
          return;
        }
        let currentRules;
        try {
          currentRules = await fetchAttendanceRules(subjectId);
        } catch (failure) {
          if (!draft) throw failure;
          // A cached draft remains editable offline; submission still requires a fresh check.
          currentRules = draft.rules;
          if (!ignore)
            setError(
              "Connection unavailable. Your local draft is restored; retry when connected.",
            );
        }
        if (ignore) return;
        setRules(currentRules);
        const matchingDraft = readAttendanceDraft(
          scope,
          date,
          currentRules.revision,
        );
        const currentRoster = students.length
          ? students
          : matchingDraft?.roster || [];
        setRoster(currentRoster);
        if (draft && draft.rules.revision !== currentRules.revision)
          setError(
            "A saved draft belongs to an earlier semester and has not been applied to this cohort.",
          );
        let daily = [];
        if (
          !matchingDraft &&
          currentRules.start_date &&
          date >= currentRules.start_date &&
          currentRoster.length
        ) {
          const response = await fetch(
            `${process.env.REACT_APP_BACKEND_URL}api/attendance/${encodeURIComponent(subjectId)}/daily?date=${date}`,
            {
              headers: {
                Authorization: `Bearer ${localStorage.getItem("token")}`,
              },
            },
          );
          daily = await response.json();
          if (!response.ok || !Array.isArray(daily))
            throw new Error(
              daily?.error ||
                "Failed to load attendance. Retry before editing.",
            );
        }
        if (ignore) return;
        setAttendanceMap(
          Object.fromEntries(
            currentRoster.map((student) => [
              student.id,
              {
                present: matchingDraft
                  ? matchingDraft.marks[student.id] === true
                  : daily.find(
                      (row) => String(row.studentId) === String(student.id),
                    )?.present === true,
              },
            ]),
          ),
        );
        setHasDraft(Boolean(matchingDraft));
        setLoadedFor(context);
      } catch (failure) {
        if (!ignore) setError(failure.message || "Unable to load attendance.");
      } finally {
        if (!ignore) setLoading(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [scope, subjectId, date, students, attempt, context]);

  const persist = (nextMap) => {
    try {
      const draft = saveAttendanceDraft(scope, {
        date,
        rules,
        roster,
        marks: Object.fromEntries(
          Object.entries(nextMap).map(([id, row]) => [id, row.present]),
        ),
      });
      setStorageError("");
      setHasDraft(true);
      return draft;
    } catch {
      setStorageError(
        "Local storage is unavailable. Keep this page open until attendance is submitted.",
      );
      return null;
    }
  };
  const changeMarks = (nextMap) => {
    if (!canEdit) return;
    setAttendanceMap(nextMap);
    persist(nextMap);
  };
  const toggleStudent = (id) =>
    changeMarks({
      ...attendanceMap,
      [id]: { present: !attendanceMap[id]?.present },
    });
  const setAllStudents = (present) =>
    changeMarks(Object.fromEntries(roster.map(({ id }) => [id, { present }])));

  const handleSave = useSingleFlight(async () => {
    if (!canEdit || !roster.length) return;
    setSaving(true);
    setError("");
    const draft = persist(attendanceMap);
    try {
      const currentRules = await fetchAttendanceRules(subjectId);
      if (currentRules.revision !== rules.revision)
        throw new Error(
          "The academic cycle changed. Your draft is kept for its original semester.",
        );
      setRules(currentRules);
      if (!currentRules.start_date)
        throw new Error("The admin must save the semester start month first.");
      if (date < currentRules.start_date)
        throw new Error(
          `Attendance cannot be before ${currentRules.start_date}.`,
        );
      const attendance = roster.map(({ id }) => ({
        student_id: id,
        present: attendanceMap[id]?.present === true,
      }));
      const response = await fetch(
        `${process.env.REACT_APP_BACKEND_URL}api/attendance/${encodeURIComponent(subjectId)}/mark`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${localStorage.getItem("token")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            date,
            attendance,
            termRevision: currentRules.revision,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Failed to submit attendance.");
      try {
        clearAttendanceDraft(draft);
        setHasDraft(false);
      } catch {
        setStorageError(
          "Attendance was submitted, but this device could not clear its local draft.",
        );
      }
      classDates.refresh();
      showAlert?.("Saved", "Attendance submitted successfully", "success");
      Promise.resolve(onSaved?.()).catch(() => {});
    } catch (failure) {
      setError(
        `${failure.message || "Submission failed."} Your marks are kept; retry without taking attendance again.`,
      );
    } finally {
      setSaving(false);
    }
  });

  // ---------------------------------------------------------
  // PRESENT COUNT
  // ---------------------------------------------------------

  const presentCount = Object.values(attendanceMap).filter(
    (entry) => entry.present,
  ).length;

  // ---------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------

  return (
    <div className="manual-attendance-panel">
      {/* DATE + SUMMARY */}

      <div className="row g-2 mb-3">
        <div className="col-sm-5">
          <PremiumDatePicker
            label="Date"
            value={date}
            maxDate={today}
            minDate={rules?.start_date}
            disabled={saving || loading || !rules?.start_date}
            recordedDates={classDates.dates}
            classDatesLoading={classDates.loading}
            classDatesError={classDates.error}
            onRetryClassDates={classDates.refresh}
            onChange={setDate}
          />
        </div>

        <div className="col-sm-7 d-flex align-items-end">
          <div className="manual-summary-pill">
            {presentCount}/{roster.length} students marked present
          </div>
        </div>
      </div>

      {hasDraft && (
        <p
          role="status"
          className="tw-rounded-lg tw-bg-emerald-50 tw-p-3 tw-text-sm tw-text-emerald-900"
        >
          Draft saved on this device. It will remain until submission succeeds.
        </p>
      )}
      {storageError && (
        <p role="alert" className="tw-text-sm tw-text-red-700">
          {storageError}
        </p>
      )}
      {rules && boundaryError && (
        <p
          role="alert"
          className="tw-rounded-lg tw-bg-amber-50 tw-p-3 tw-text-sm tw-text-amber-900"
        >
          {boundaryError}
        </p>
      )}
      {/* ERROR */}

      {error && (
        <div role="alert" className="alert alert-danger py-2 small mb-3">
          <i className="fa fa-times-circle me-1"></i>
          {error}{" "}
          <button
            type="button"
            className="tw-min-h-11 tw-border-0 tw-bg-transparent tw-font-semibold tw-underline"
            disabled={saving || loading}
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry connection
          </button>
        </div>
      )}

      {/* LOADING */}
      {!loading && !roster.length && !error && (
        <p className="tw-text-sm tw-text-slate-600">
          No students enrolled. Contact your administrator.
        </p>
      )}

      {loading ? (
        <div className="text-muted small py-2">
          <span className="spinner-border spinner-border-sm me-2"></span>
          Loading attendance for the selected date...
        </div>
      ) : (
        <>
          <div className="manual-attendance-section">
            {/* HEADER */}

            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="fw-semibold small">Student List</span>

              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn btn-outline-success btn-xs"
                  disabled={!canEdit}
                  onClick={() => setAllStudents(true)}
                >
                  Mark All Present
                </button>

                <button
                  type="button"
                  className="btn btn-outline-danger btn-xs"
                  disabled={!canEdit}
                  onClick={() => setAllStudents(false)}
                >
                  Mark All Absent
                </button>
              </div>
            </div>

            {/* STUDENT LIST */}

            <div className="manual-attendance-list">
              {roster.map((student) => {
                const isPresent = Boolean(attendanceMap[student.id]?.present);

                return (
                  <div
                    key={student.id}
                    className={`manual-attendance-row ${
                      isPresent ? "present" : "absent"
                    }`}
                    role="button"
                    tabIndex={canEdit ? 0 : -1}
                    aria-label={`${student.name}: ${isPresent ? "Present" : "Absent"}`}
                    aria-pressed={isPresent}
                    aria-disabled={!canEdit}
                    onKeyDown={(event) => {
                      if (event.key === " " || event.key === "Enter") {
                        event.preventDefault();
                        toggleStudent(student.id);
                      }
                    }}
                    onClick={() => toggleStudent(student.id)}
                  >
                    {/* AVATAR */}

                    <div className="manual-attendance-avatar">
                      {student.avatar ? (
                        <img src={student.avatar} alt={student.name} />
                      ) : (
                        student.name?.charAt(0)?.toUpperCase() || "?"
                      )}
                    </div>

                    {/* STUDENT INFO */}

                    <div className="manual-attendance-info">
                      <div className="manual-attendance-name">
                        {student.name}
                      </div>

                      <div className="manual-attendance-meta">
                        {student.roll}
                      </div>
                    </div>

                    {/* STATUS */}

                    <div className="manual-attendance-toggle">
                      <span
                        className={`badge ${
                          isPresent ? "bg-success" : "bg-danger"
                        }`}
                      >
                        {isPresent ? "Present" : "Absent"}
                      </span>

                      <i
                        className={`fa fa-toggle-${
                          isPresent ? "on text-success" : "off text-secondary"
                        } ms-2`}
                      ></i>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* SAVE */}

            <button
              type="button"
              className="btn btn-success btn-sm w-100 mt-3"
              disabled={!canEdit || !roster.length}
              onClick={handleSave}
            >
              {saving ? (
                <>
                  <span className="spinner-border spinner-border-sm me-2"></span>
                  Saving...
                </>
              ) : (
                <>
                  <i className="fa fa-save me-2"></i>
                  Submit Attendance
                </>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default ManualAttendancePanel;
