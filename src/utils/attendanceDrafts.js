const PREFIX = "attendify.attendance.v1:";

export function attendanceScope(subjectId) {
  try {
    const token = localStorage.getItem("token") || "";
    let teacherId;
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      teacherId = JSON.parse(atob(payload)).id;
    } catch {
      teacherId = JSON.parse(localStorage.getItem("user") || "null")?.id;
    }
    return teacherId && subjectId
      ? `${PREFIX}${encodeURIComponent(JSON.stringify([process.env.REACT_APP_BACKEND_URL || "/", String(teacherId), String(subjectId)]))}:`
      : null;
  } catch {
    return null;
  }
}

export function readAttendanceDraft(scope, date, revision) {
  if (!scope) return null;
  const drafts = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(scope)) continue;
    try {
      const draft = JSON.parse(localStorage.getItem(key));
      if (
        draft?.version !== 1 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
        !Number.isInteger(draft.rules?.revision) ||
        !Array.isArray(draft.roster) ||
        !draft.marks ||
        Object.values(draft.marks).some((value) => typeof value !== "boolean")
      )
        continue;
      if (date && draft.date !== date) continue;
      if (revision !== undefined && draft.rules.revision !== revision) continue;
      drafts.push({ ...draft, key });
    } catch {
      // Ignore unreadable entries without deleting other recoverable drafts.
    }
  }
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
}

export function saveAttendanceDraft(scope, { date, rules, roster, marks }) {
  if (!scope) throw new Error("Sign in again before saving attendance.");
  const key = `${scope}${rules.revision}:${date}`;
  const draft = {
    version: 1,
    date,
    rules: { revision: rules.revision, start_date: rules.start_date },
    roster: roster.map(({ id, name, roll }) => ({
      id: String(id),
      name,
      roll,
    })),
    marks: { ...marks },
    updatedAt: Date.now(),
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  };
  localStorage.setItem(key, JSON.stringify(draft));
  return { ...draft, key };
}

export function clearAttendanceDraft(draft) {
  if (
    draft &&
    JSON.parse(localStorage.getItem(draft.key) || "null")?.id === draft.id
  )
    localStorage.removeItem(draft.key);
}

export async function fetchAttendanceRules(subjectId) {
  const response = await fetch(
    `${process.env.REACT_APP_BACKEND_URL}api/attendance/${encodeURIComponent(subjectId)}/rules`,
    {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      cache: "no-store",
    },
  );
  const rules = await response.json();
  if (!response.ok)
    throw new Error(rules.error || "Unable to check the semester start month.");
  if (
    !Number.isInteger(rules.revision) ||
    (rules.start_date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(rules.start_date))
  )
    throw new Error("Invalid semester start-month information.");
  return rules;
}
