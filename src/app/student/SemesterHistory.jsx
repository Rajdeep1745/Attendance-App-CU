import AlertContext from "../../context/alert/AlertContext";
import { useContext, useEffect, useState } from "react";

export default function SemesterHistory() {
  const { showAlert } = useContext(AlertContext);
  const [data, setData] = useState(null);
  const [semester, setSemester] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch(`${process.env.REACT_APP_BACKEND_URL}api/users/me/history`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Unable to load semester history");
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          showAlert("Attendance history", e.message, "danger");
        }
      });
    return () => controller.abort();
  }, [attempt, showAlert]);
  if (error)
    return (
      <div>
        Could not load attendance history.{" "}
        <button onClick={() => setAttempt((a) => a + 1)}>Retry</button>
      </div>
    );
  if (!data) return <p role="status">Loading academic history…</p>;
  const semesters = [...new Set(data.history.map((row) => row.semester))];
  const records = data.history.filter(
    (row) => !semester || String(row.semester) === semester,
  );
  return (
    <section className="tw-space-y-5 tw-text-slate-900">
      <div>
        <span className="tw-rounded-full tw-bg-violet-100 tw-px-3 tw-py-1 tw-text-sm tw-font-semibold tw-text-violet-800">
          {data.status === "passed" ? "Passed" : "Active student"}
        </span>
        <h1 className="tw-mt-4 tw-text-2xl tw-font-bold">
          Semester attendance history
        </h1>
        <p className="tw-text-slate-600">
          {data.status === "passed"
            ? `${data.program} · Attendance totals from your completed semesters.`
            : "Choose a subject to view current attendance. Your semester totals are backed up when upgraded, and your complete history becomes available after passing the final semester."}
        </p>
      </div>
      {data.status === "passed" && (
        <>
          <label className="tw-flex tw-max-w-xs tw-flex-col tw-gap-2 tw-font-semibold">
            Semester
            <select
              className="tw-min-h-11 tw-rounded-lg tw-border tw-border-solid tw-border-slate-300 tw-bg-white tw-px-3"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
            >
              <option value="">All semesters</option>
              {semesters.map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
          </label>
          {!records.length ? (
            <p>No archived attendance is available.</p>
          ) : (
            <div className="tw-grid tw-gap-4 md:tw-grid-cols-2">
              {records.map((row) => (
                <article
                  key={`${row.program}-${row.semester}-${row.subject_id}`}
                  className="tw-rounded-xl tw-border tw-border-solid tw-border-slate-200 tw-bg-white tw-p-5"
                >
                  <p className="tw-m-0 tw-text-sm tw-text-slate-500">
                    Semester {row.semester}
                  </p>
                  <h2 className="tw-my-2 tw-text-lg tw-font-semibold">
                    {row.subject_name}
                  </h2>
                  <p className="tw-m-0 tw-text-violet-800">
                    {row.attended_classes} / {row.total_classes} classes ·{" "}
                    {row.percentage}%
                  </p>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
