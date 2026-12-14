import AlertContext from "../context/alert/AlertContext";
import { useCallback, useContext, useEffect, useState } from "react";

export default function useRecordedClassDates(subjectId) {
  const { showAlert } = useContext(AlertContext);
  const [dates, setDates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setDates([]);
    setError("");
    if (!subjectId) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    fetch(
      `${process.env.REACT_APP_BACKEND_URL}api/attendance/${encodeURIComponent(subjectId)}/graph`,
      {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        signal: controller.signal,
      },
    )
      .then(async (response) => {
        const rows = await response.json();
        if (!response.ok || !Array.isArray(rows))
          throw new Error("Unable to load recorded class dates.");
        if (!controller.signal.aborted)
          setDates([
            ...new Set(
              rows
                .map((row) => row.date)
                .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)),
            ),
          ]);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          showAlert(
            "Attendance calendar",
            "Class-date highlights could not load. You can still choose a date.",
            "danger",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [subjectId, revision, showAlert]);
  return { dates, loading, error, refresh };
}
