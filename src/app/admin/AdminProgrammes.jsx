import AlertContext from "../../context/alert/AlertContext";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { GraduationCap, Plus, Pencil, Search, Trash2 } from "lucide-react";
import AdminModal from "./AdminModal";
import { adminRequest } from "../../utils/adminApi";
import { primaryButton, secondaryButton, inputField } from "./adminStyles";

export default function AdminProgrammes() {
  const [programmes, setProgrammes] = useState(null);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ program: "", semesters: "8" });
  const [error, setError] = useState("");
  const { showAlert } = useContext(AlertContext);
  const reportError = useCallback(
    (message) => {
      setError(message);
      showAlert("Error", message, "danger");
    },
    [showAlert],
  );
  const reportSuccess = (message) => showAlert("Success", message, "success");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const load = useCallback(
    async () => setProgrammes((await adminRequest("programmes")).programmes),
    [],
  );
  useEffect(() => {
    load().catch((e) => reportError(e.message));
  }, [load, reportError]);
  const open = (programme, kind = "edit") => {
    setForm({
      program: programme?.program || "",
      semesters: String(programme?.semesters?.length || 8),
    });
    setError("");
    setModal({ original: programme?.program || null, kind });
  };
  const close = () => {
    if (!busy) {
      setModal(null);
      setError("");
    }
  };
  const save = async (event) => {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await adminRequest(
        modal.original
          ? `programmes/${encodeURIComponent(modal.original)}`
          : "programmes",
        modal.kind === "delete" ? "DELETE" : modal.original ? "PATCH" : "POST",
        modal.kind === "delete"
          ? undefined
          : { program: form.program.trim(), semesters: Number(form.semesters) },
      );
      await load();
      reportSuccess(
        `${form.program.trim()} ${modal.kind === "delete" ? "deleted" : modal.original ? "updated" : "added"}.`,
      );
      setModal(null);
    } catch (e) {
      reportError(e.message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const filtered = (programmes || []).filter((item) =>
    item.program.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="tw-space-y-6 tw-text-neutral-900">
      <div className="tw-flex tw-flex-wrap tw-items-start tw-justify-between tw-gap-4">
        <div>
          <h1 className="tw-m-0 tw-text-2xl tw-font-bold tw-tracking-tight">
            Programmes
          </h1>
          <p className="tw-mb-0 tw-mt-2 tw-text-sm tw-leading-6 tw-text-neutral-500">
            Manage the programmes and semesters available across Attendify.
          </p>
        </div>
        <button className={primaryButton} onClick={() => open(null)}>
          <Plus size={16} aria-hidden="true" /> Add programme
        </button>
      </div>
      {error && !modal && (
        <div className="tw-flex tw-items-center tw-gap-3 tw-text-sm tw-text-neutral-600">
          Could not load programmes.
          <button
            className="tw-border-0 tw-bg-transparent tw-font-semibold tw-text-neutral-800 tw-underline"
            onClick={() => {
              setError("");
              load().catch((e) => reportError(e.message));
            }}
          >
            Retry
          </button>
        </div>
      )}
      <div className="tw-overflow-hidden tw-rounded-2xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white">
        <div className="tw-border-0 tw-border-b tw-border-solid tw-border-neutral-200 tw-p-5">
          <label className="tw-flex tw-max-w-md tw-items-center tw-gap-3">
            <Search size={18} aria-hidden="true" />
            <input
              className={inputField}
              aria-label="Search programmes"
              placeholder="Search programmes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        {!programmes ? (
          <p role="status" className="tw-p-6 tw-text-sm tw-text-neutral-500">
            Loading programmes...
          </p>
        ) : !filtered.length ? (
          <div className="tw-p-10 tw-text-center">
            <GraduationCap
              size={32}
              className="tw-mx-auto tw-text-neutral-400"
              aria-hidden="true"
            />
            <p className="tw-mb-1 tw-font-semibold">
              {search ? "No matching programmes" : "No programmes yet"}
            </p>
            <p className="tw-text-sm tw-text-neutral-500">
              {search
                ? "Try another programme name."
                : "Add a programme to start organising subjects and student batches."}
            </p>
          </div>
        ) : (
          <div className="tw-divide-x-0 tw-divide-y tw-divide-solid tw-divide-neutral-100">
            {filtered.map((item) => (
              <article
                key={item.program}
                className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-4 tw-p-5"
              >
                <div className="tw-flex tw-items-center tw-gap-4">
                  <div className="tw-flex tw-h-11 tw-w-11 tw-items-center tw-justify-center tw-rounded-xl tw-bg-neutral-100">
                    <GraduationCap size={21} aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="tw-m-0 tw-text-base tw-font-semibold">
                      {item.program}
                    </h2>
                    <p className="tw-mb-0 tw-mt-1 tw-text-sm tw-text-neutral-500">
                      {item.semesters.length} semesters / {item.students}{" "}
                      students / {item.subjects} subjects
                    </p>
                  </div>
                </div>
                <div className="tw-flex tw-flex-wrap tw-gap-2">
                  <button
                    className={`${secondaryButton} tw-text-red-700`}
                    aria-label={`Delete ${item.program}`}
                    onClick={() => open(item, "delete")}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span className="tw-sr-only">Delete</span>
                  </button>
                  <button
                    className={secondaryButton}
                    aria-label={`Edit ${item.program}`}
                    onClick={() => open(item)}
                  >
                    <Pencil size={15} aria-hidden="true" />
                    Edit
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <AdminModal
        open={Boolean(modal)}
        title={
          modal?.kind === "delete"
            ? "Delete programme?"
            : modal?.original
              ? "Edit programme"
              : "Add programme"
        }
        onClose={close}
        busy={busy}
        subtitle={
          modal?.kind === "delete"
            ? "Only unused programmes can be deleted."
            : "Set the programme name and its total number of semesters."
        }
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              form="programme-form"
              className={`${primaryButton} ${modal?.kind === "delete" ? "tw-border-red-600 tw-bg-red-600 hover:tw-bg-red-700" : ""}`}
              disabled={busy}
            >
              {busy
                ? "Saving..."
                : modal?.kind === "delete"
                  ? "Delete programme"
                  : "Save programme"}
            </button>
          </>
        }
      >
        <form id="programme-form" className="tw-space-y-5" onSubmit={save}>
          {modal?.kind === "delete" ? (
            <p className="tw-text-sm tw-leading-6">
              Delete {modal.original}? Programmes linked to students, subjects,
              batches or attendance history cannot be deleted.
            </p>
          ) : (
            <>
              <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
                Programme name
                <input
                  required
                  maxLength={80}
                  className={inputField}
                  value={form.program}
                  placeholder="e.g. B.Tech"
                  onChange={(e) =>
                    setForm({ ...form, program: e.target.value })
                  }
                />
              </label>
              <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
                Number of semesters
                <input
                  required
                  type="number"
                  min="1"
                  max="32"
                  className={inputField}
                  value={form.semesters}
                  onChange={(e) =>
                    setForm({ ...form, semesters: e.target.value })
                  }
                />
              </label>
              <p className="tw-rounded-xl tw-bg-neutral-50 tw-p-4 tw-text-sm tw-leading-6 tw-text-neutral-600">
                Semesters run consecutively from 1. Renaming a programme updates
                its students, subjects, batches and attendance history together.
                Semesters in use cannot be removed.
              </p>
            </>
          )}
        </form>
      </AdminModal>
    </section>
  );
}
