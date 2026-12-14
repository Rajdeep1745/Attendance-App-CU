import AlertContext from "../../context/alert/AlertContext";
import { useContext, useRef, useState } from "react";
import { Users, X } from "lucide-react";
import AdminModal from "./AdminModal";
import { adminRequest } from "../../utils/adminApi";
import { primaryButton, secondaryButton, inputField } from "./adminStyles";

export default function TeachingTeamModal({
  subject,
  teachers,
  onClose,
  onSaved,
}) {
  const [teacherId, setTeacherId] = useState(subject.teacher_id || "");
  const [assistantIds, setAssistantIds] = useState(
    (subject.teaching_assistants || []).map((teacher) => teacher.teacher_id),
  );
  const [saving, setSaving] = useState(false);
  const { showAlert } = useContext(AlertContext);
  const locked = useRef(false);
  const available = teachers.filter(
    (teacher) => teacher.id !== teacherId && !assistantIds.includes(teacher.id),
  );
  const save = async (event) => {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      const result = await adminRequest(
        `subjects/${encodeURIComponent(subject.subject_id)}/teacher`,
        "PATCH",
        { teacherId: teacherId || null, assistantIds },
      );
      onSaved(result.subject);
    } catch (e) {
      showAlert("Error", e.message, "danger");
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };
  return (
    <AdminModal
      open
      title="Assign teacher"
      subtitle={`${subject.name} · ${subject.program} · Semester ${subject.semester}`}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button
            type="button"
            className={secondaryButton}
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="teaching-team-form"
            className={primaryButton}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save teaching team"}
          </button>
        </>
      }
    >
      <form id="teaching-team-form" className="tw-space-y-6" onSubmit={save}>
        <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
          Primary teacher
          <select
            className={inputField}
            value={teacherId}
            disabled={saving}
            onChange={(event) => {
              setTeacherId(event.target.value);
              setAssistantIds((ids) =>
                ids.filter((id) => id !== event.target.value),
              );
            }}
          >
            <option value="">Unassigned</option>
            {teachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.name} — {teacher.email}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="tw-m-0 tw-min-w-0 tw-space-y-3 tw-border-0 tw-p-0">
          <legend className="tw-mb-2 tw-text-sm tw-font-semibold">
            Teaching assistants
          </legend>
          <p className="tw-m-0 tw-text-sm tw-leading-6 tw-text-neutral-500">
            Teaching assistants have the same class, attendance and subject
            permissions as the primary teacher.
          </p>
          <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
            Add teaching assistant
            <select
              className={inputField}
              value=""
              disabled={saving || !available.length}
              onChange={(event) => {
                if (event.target.value)
                  setAssistantIds((ids) => [...ids, event.target.value]);
              }}
            >
              <option value="">
                {available.length
                  ? "Choose a teaching assistant"
                  : "No more teachers available"}
              </option>
              {available.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.name} — {teacher.email}
                </option>
              ))}
            </select>
          </label>
          {!assistantIds.length ? (
            <div className="tw-flex tw-items-center tw-gap-3 tw-rounded-xl tw-border tw-border-dashed tw-border-neutral-200 tw-p-4 tw-text-sm tw-text-neutral-500">
              <Users size={18} aria-hidden="true" />
              No teaching assistants assigned
            </div>
          ) : (
            <ul className="tw-m-0 tw-list-none tw-space-y-2 tw-p-0">
              {assistantIds.map((id) => {
                const teacher = teachers.find((item) => item.id === id);
                return (
                  <li
                    key={id}
                    className="tw-flex tw-items-center tw-justify-between tw-gap-3 tw-rounded-xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-neutral-50 tw-px-4 tw-py-3"
                  >
                    <div className="tw-min-w-0">
                      <p className="tw-m-0 tw-text-sm tw-font-semibold">
                        {teacher?.name || "Teacher no longer available"}
                      </p>
                      <p className="tw-mb-0 tw-mt-1 tw-truncate tw-text-xs tw-text-neutral-500">
                        {teacher?.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`Remove ${teacher?.name || "assistant"}`}
                      className="tw-flex tw-h-11 tw-w-11 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-lg tw-border-0 tw-bg-transparent tw-text-neutral-500 hover:tw-bg-white hover:tw-text-red-700 focus-visible:tw-outline"
                      onClick={() =>
                        setAssistantIds((ids) =>
                          ids.filter((item) => item !== id),
                        )
                      }
                    >
                      <X size={17} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      </form>
    </AdminModal>
  );
}
