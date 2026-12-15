import AlertContext from "../../context/alert/AlertContext";
import YearPicker from "./YearPicker";
import { parseCsv, batchColumns } from "../../utils/studentSpreadsheet";
import { downloadAccountCredentials } from "../../utils/accountCredentials";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Eye,
  Layers,
  Pencil,
  Search,
  Plus,
  Upload,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import AdminModal from "./AdminModal";
import { adminRequest } from "../../utils/adminApi";
import { primaryButton, secondaryButton, inputField } from "./adminStyles";

export { adminRequest } from "../../utils/adminApi";

function BatchYears({ program, semesters, form, setForm, disabled }) {
  const years = Math.ceil(Number(semesters || 0) / 2);
  const endYear =
    form.start_year && years ? Number(form.start_year) + years : null;
  return (
    <>
      <YearPicker
        label="Start year"
        value={form.start_year}
        max={2200 - (years || 1)}
        disabled={disabled}
        onChange={(value) => setForm({ ...form, start_year: value })}
      />
      <div
        className="tw-rounded-xl tw-bg-neutral-50 tw-p-4 tw-text-sm tw-leading-6"
        role="status"
        aria-live="polite"
      >
        <p className="tw-m-0 tw-text-xs tw-font-medium tw-uppercase tw-tracking-wide tw-text-neutral-500">
          Batch name
        </p>
        <p className="tw-mb-0 tw-mt-1 tw-text-lg tw-font-semibold tw-text-neutral-900">
          {program || "Programme"} {form.start_year || "YYYY"}-
          {endYear ? String(endYear).slice(-2) : "YY"}
        </p>
        {years > 0 && (
          <p className="tw-mb-0 tw-mt-2 tw-text-neutral-500">
            {semesters} semesters / {years} {years === 1 ? "year" : "years"}
            {endYear ? ` / Ends in ${endYear}` : ""}.
          </p>
        )}
      </div>
    </>
  );
}

export default function AdminBatches({ dashboard = false }) {
  const [data, setData] = useState(null);
  const [programmes, setProgrammes] = useState(null);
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
  const [search, setSearch] = useState("");
  const [program, setProgram] = useState("");
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [detailAttempt, setDetailAttempt] = useState(0);
  const locked = useRef(false);
  const uploadVersion = useRef(0);

  const load = useCallback(async () => {
    const result = await adminRequest("progression");
    setData(result);
    return result;
  }, []);
  useEffect(() => {
    load().catch((e) => reportError(e.message));
  }, [load, reportError]);
  useEffect(() => {
    if (modal?.kind !== "details") return undefined;
    const controller = new AbortController();
    setDetails(null);
    setDetailError("");
    adminRequest(`batches/${modal.batch.id}`, "GET", undefined, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setDetails(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setDetailError(e.message);
          showAlert("Error", e.message, "danger");
        }
      });
    return () => controller.abort();
  }, [modal, detailAttempt, showAlert]);

  useEffect(() => {
    if (modal?.kind !== "add") return undefined;
    const controller = new AbortController();
    setProgrammes(null);
    adminRequest("programmes", "GET", undefined, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setProgrammes(result.programmes);
      })
      .catch((e) => {
        if (!controller.signal.aborted) reportError(e.message);
      });
    return () => controller.abort();
  }, [modal, reportError]);

  const run = async (action, afterSuccess) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await action();
      const refreshed = await load();
      setModal(null);
      afterSuccess?.(result, refreshed);
    } catch (e) {
      reportError(e.message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const open = (next) => {
    uploadVersion.current++;
    setError("");
    setModal(next);
  };
  const close = () => {
    if (!busy) {
      uploadVersion.current++;
      setModal(null);
      setError("");
    }
  };
  const batches = data?.batches || [];
  const eligible = batches.reduce(
    (sum, batch) => sum + Number(batch.eligible_students || 0),
    0,
  );
  const filtered = batches.filter(
    (batch) =>
      (!program || batch.program === program) &&
      `${batch.name} ${batch.program}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const upgradeBatches = modal?.batch
    ? [modal.batch]
    : batches.filter((batch) => batch.eligible_students > 0);
  const upgradeCount = upgradeBatches.reduce(
    (sum, batch) => sum + Number(batch.eligible_students || 0),
    0,
  );
  const passingCount = upgradeBatches.reduce(
    (sum, batch) => sum + Number(batch.final_students || 0),
    0,
  );
  const openCycle = (settings = data.settings, boundaryOnly = false) => {
    setForm({
      parity: settings.parity || "",
      academic_year: String(settings.academic_year),
      start_month: settings.start_month || "",
      revision: settings.revision,
    });
    open({ kind: "cycle", boundaryOnly });
  };
  const initialCycle = !data?.settings.parity;
  const cycleChanged =
    form.parity !== data?.settings.parity ||
    Number(form.academic_year) !== data?.settings.academic_year;
  const requireStartMonth = initialCycle || !cycleChanged;
  const startMonth = cycleChanged
    ? form.new_start_month || ""
    : form.start_month || "";
  const openEdit = (batch) => {
    setForm({
      start_year: String(batch.start_year),
    });
    open({ kind: "edit", batch });
  };

  return (
    <section
      className={`tw-space-y-6 tw-text-neutral-900 ${dashboard ? "tw-mt-8" : ""}`}
    >
      <div className="tw-flex tw-flex-wrap tw-items-start tw-justify-between tw-gap-4">
        <div>
          <h1 className="tw-m-0 tw-text-2xl tw-font-bold tw-tracking-tight">
            {dashboard ? "Semester progression" : "Batches"}
          </h1>
          <p className="tw-mb-0 tw-mt-2 tw-text-sm tw-leading-6 tw-text-neutral-500">
            {dashboard
              ? "Manage the academic cycle and advance eligible students."
              : "Create a batch with its first students, then manage semester progression."}
          </p>
        </div>
        {dashboard ? (
          <Link to="/admin/batches" className={secondaryButton}>
            Manage batches <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <button
            className={primaryButton}
            onClick={() => {
              setForm({
                program: "",
                start_year: "",
                rows: [],
                filename: "",
              });
              open({ kind: "add" });
            }}
          >
            <Plus size={16} aria-hidden="true" /> Add batch
          </button>
        )}
      </div>
      {error && !modal && (
        <div className="tw-flex tw-items-center tw-gap-3 tw-text-sm tw-text-neutral-600">
          Could not load academic data.
          <button
            type="button"
            className="tw-ml-2 tw-border-0 tw-bg-transparent tw-font-semibold tw-text-neutral-800 tw-underline"
            disabled={busy}
            onClick={() => run(async () => {})}
          >
            Retry
          </button>
        </div>
      )}
      {!data ? (
        <div
          role="status"
          className="tw-rounded-2xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white tw-p-8 tw-text-neutral-500"
        >
          Loading academic cohorts…
        </div>
      ) : (
        <>
          <div className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-5 tw-rounded-2xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white tw-p-5 sm:tw-p-6">
            <div className="tw-flex tw-items-start tw-gap-4">
              <span className="tw-flex tw-h-11 tw-w-11 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-xl tw-bg-neutral-100">
                <CalendarDays size={21} aria-hidden="true" />
              </span>
              <div>
                <p className="tw-m-0 tw-text-xs tw-font-semibold tw-uppercase tw-tracking-wider tw-text-neutral-500">
                  Academic cycle
                </p>
                <h2 className="tw-mb-1 tw-mt-2 tw-text-lg tw-font-semibold">
                  {data.settings.academic_year}–
                  {Number(data.settings.academic_year) + 1}
                  <span className="tw-mx-2 tw-text-neutral-300">/</span>
                  {data.settings.parity
                    ? `${data.settings.parity === "even" ? "Even" : "Odd"} semesters`
                    : "Cycle not selected"}
                </h2>
                <p className="tw-m-0 tw-text-sm tw-text-neutral-500">
                  {eligible} {eligible === 1 ? "student is" : "students are"}{" "}
                  eligible to move into this cycle.
                </p>
                {data.settings.start_month && (
                  <p className="tw-mb-0 tw-mt-2 tw-text-sm tw-text-neutral-600">
                    Attendance starts {data.settings.start_month}. Earlier dates
                    are excluded.
                  </p>
                )}
              </div>
            </div>
            <div className="tw-flex tw-flex-wrap tw-gap-3">
              <button
                className={secondaryButton}
                disabled={busy}
                onClick={() => openCycle()}
              >
                Change cycle
              </button>
              <button
                className={primaryButton}
                disabled={busy || !eligible}
                onClick={() => open({ kind: "upgrade" })}
              >
                Upgrade students <ArrowUpRight size={16} aria-hidden="true" />
              </button>
              {data.settings.parity && (
                <button
                  className={secondaryButton}
                  disabled={busy}
                  onClick={() => openCycle(data.settings, true)}
                >
                  {data.settings.start_month
                    ? "Edit start month"
                    : "Set start month"}
                </button>
              )}
            </div>
          </div>
          {data.settings.parity &&
            (data.settings.requires_upgrade || !data.settings.start_month) && (
              <div
                role="status"
                className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-3 tw-rounded-xl tw-border tw-border-solid tw-border-amber-200 tw-bg-amber-50 tw-p-4 tw-text-sm tw-leading-6 tw-text-amber-900"
              >
                <span>
                  {data.settings.requires_upgrade
                    ? "Attendance is paused until students are upgraded. You can set or edit the semester start month at any time."
                    : "Attendance is paused until the semester start month is saved."}
                </span>
              </div>
            )}
          {!dashboard && (
            <div className="tw-overflow-hidden tw-rounded-2xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white">
              <div className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-4 tw-border-0 tw-border-b tw-border-solid tw-border-neutral-100 tw-p-5">
                <div>
                  <h2 className="tw-m-0 tw-text-base tw-font-semibold">
                    Student cohorts
                  </h2>
                  <p className="tw-mb-0 tw-mt-1 tw-text-xs tw-text-neutral-500">
                    View batch details or make corrections.
                  </p>
                </div>
                <div className="tw-flex tw-w-full tw-flex-col tw-gap-3 sm:tw-w-auto sm:tw-flex-row">
                  <label className="tw-relative">
                    <span className="tw-sr-only">Search batches</span>
                    <Search
                      size={16}
                      aria-hidden="true"
                      className="tw-pointer-events-none tw-absolute tw-left-3 tw-top-3.5 tw-text-neutral-400"
                    />
                    <input
                      className={`${inputField} tw-pl-9`}
                      placeholder="Search batches"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                  <label>
                    <span className="tw-sr-only">Filter programme</span>
                    <select
                      className={inputField}
                      value={program}
                      onChange={(e) => setProgram(e.target.value)}
                    >
                      <option value="">All programmes</option>
                      {[...new Set(batches.map((batch) => batch.program))].map(
                        (item) => (
                          <option key={item}>{item}</option>
                        ),
                      )}
                    </select>
                  </label>
                </div>
              </div>
              {!filtered.length ? (
                <div className="tw-p-10 tw-text-center">
                  <Layers
                    size={30}
                    aria-hidden="true"
                    className="tw-mx-auto tw-mb-4 tw-text-neutral-400"
                  />
                  <h3 className="tw-text-base tw-font-semibold">
                    {batches.length
                      ? "No matching batches"
                      : "Your cohorts will appear here"}
                  </h3>
                  <p className="tw-mx-auto tw-max-w-md tw-text-sm tw-leading-6 tw-text-neutral-500">
                    {batches.length
                      ? "Try a different name or programme filter."
                      : "Create a batch here with its first students. Later uploads in Students must reference an existing batch."}
                  </p>
                  {!batches.length && (
                    <Link className={secondaryButton} to="/admin/students">
                      Open Students{" "}
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              ) : (
                <div className="tw-divide-y tw-divide-neutral-100">
                  {filtered.map((batch) => (
                    <article
                      key={batch.id}
                      className="tw-grid tw-items-center tw-gap-5 tw-p-5 lg:tw-grid-cols-[minmax(180px,1.2fr)_minmax(160px,1fr)_auto] sm:tw-px-6"
                    >
                      <div>
                        <h3 className="tw-m-0 tw-text-base tw-font-semibold">
                          {batch.name}
                        </h3>
                      </div>
                      <div>
                        <span
                          className={`tw-inline-flex tw-items-center tw-gap-1 tw-rounded-full tw-px-3 tw-py-1 tw-text-sm tw-font-medium ${batch.active_students > 0 ? "tw-bg-emerald-50 tw-text-emerald-800" : "tw-bg-neutral-100 tw-text-neutral-700"}`}
                        >
                          {batch.active_students > 0
                            ? batch.active_students
                            : batch.students}{" "}
                          {Number(batch.students) === 0
                            ? "(empty)"
                            : batch.active_students > 0
                              ? "active"
                              : "passed"}
                        </span>
                      </div>
                      <div className="tw-flex tw-flex-wrap tw-gap-2">
                        <button
                          aria-label={`View ${batch.name}`}
                          className={secondaryButton}
                          onClick={() => open({ kind: "details", batch })}
                        >
                          <Eye size={16} aria-hidden="true" />
                          View batch
                        </button>
                        <button
                          aria-label={`Edit ${batch.name}`}
                          className={`${secondaryButton} tw-px-3`}
                          onClick={() => openEdit(batch)}
                        >
                          <Pencil size={16} aria-hidden="true" />
                          <span className="tw-sr-only">Edit</span>
                        </button>
                        <button
                          aria-label={`Delete ${batch.name}`}
                          className={`${secondaryButton} tw-text-red-700`}
                          onClick={() => open({ kind: "delete", batch })}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                          <span className="tw-sr-only">Delete</span>
                        </button>
                        <button
                          aria-label={`Upgrade ${batch.name}`}
                          className={`${primaryButton} tw-px-3`}
                          disabled={busy || !batch.eligible_students}
                          onClick={() => open({ kind: "upgrade", batch })}
                        >
                          <ArrowUpRight size={17} aria-hidden="true" />
                          <span className="tw-sr-only">Upgrade batch</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <AdminModal
        open={modal?.kind === "cycle"}
        title="Change academic cycle"
        subtitle={
          modal?.boundaryOnly
            ? "Set the first month for attendance in this semester."
            : "Select the incoming semester cycle. Teacher subjects follow this setting."
        }
        onClose={close}
        busy={busy}
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              form="academic-cycle-form"
              type="submit"
              className={primaryButton}
              disabled={busy || (requireStartMonth && !startMonth)}
            >
              {busy
                ? "Saving…"
                : modal?.boundaryOnly
                  ? "Save start month"
                  : "Save cycle"}
            </button>
          </>
        }
      >
        <form
          id="academic-cycle-form"
          className="tw-space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const settings = await adminRequest("progression", "PATCH", {
                parity: form.parity,
                academic_year: Number(form.academic_year),
                revision: form.revision,
                ...(startMonth ? { start_month: startMonth } : {}),
              });
              reportSuccess(
                modal?.boundaryOnly
                  ? settings.requires_upgrade
                    ? "Semester start month saved. Upgrade students to enable attendance."
                    : "Semester start month saved. Attendance is enabled."
                  : "Academic cycle updated.",
              );
            });
          }}
        >
          <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
            Academic starting year
            <input
              required
              type="number"
              min="1900"
              max="2199"
              className={inputField}
              value={form.academic_year || ""}
              disabled={busy || modal?.boundaryOnly}
              onChange={(e) =>
                setForm({ ...form, academic_year: e.target.value })
              }
            />
          </label>
          <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
            Active semesters
            <select
              required
              className={inputField}
              value={form.parity || ""}
              disabled={busy || modal?.boundaryOnly}
              onChange={(e) => setForm({ ...form, parity: e.target.value })}
            >
              <option value="" disabled>
                Select semester cycle
              </option>
              <option value="odd">Odd semesters</option>
              <option value="even">Even semesters</option>
            </select>
          </label>
          <div className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
            <label htmlFor="semester-start-month">
              Semester start month
              {requireStartMonth ? " (required)" : " (optional)"}
            </label>
            <input
              id="semester-start-month"
              required={requireStartMonth}
              type="month"
              min="1900-01"
              max="2200-12"
              className={inputField}
              value={startMonth}
              disabled={busy}
              aria-describedby="semester-start-month-help"
              onChange={(event) =>
                setForm({
                  ...form,
                  [cycleChanged ? "new_start_month" : "start_month"]:
                    event.target.value,
                })
              }
            />
            <p
              id="semester-start-month-help"
              className="tw-text-xs tw-font-normal tw-leading-5 tw-text-neutral-500"
            >
              Attendance starts on the first day of this month for every subject
              in the selected semester cycle. Earlier dates cannot be recorded
              or counted. You can edit this month later without upgrading
              students.
              {cycleChanged &&
                !initialCycle &&
                " Set it now or leave it blank to choose after upgrading. Attendance stays paused while an upgrade or start month is pending."}
            </p>
          </div>
          {error && (
            <p role="alert" className="tw-m-0 tw-text-sm tw-text-red-700">
              {error}
            </p>
          )}
        </form>
      </AdminModal>

      <AdminModal
        open={modal?.kind === "add"}
        title="Add batch"
        subtitle="Select a programme, choose its starting year and upload students."
        onClose={close}
        busy={busy}
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={primaryButton}
              type="submit"
              form="batch-add-form"
              disabled={
                busy ||
                !form.rows?.length ||
                !form.program ||
                !form.start_year ||
                !data?.settings.parity
              }
            >
              {busy ? "Creating..." : "Create batch"}
            </button>
          </>
        }
      >
        <form
          id="batch-add-form"
          className="tw-space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              const result = await adminRequest("batches", "POST", {
                program: form.program,
                start_year: Number(form.start_year),
                students: form.rows,
              });
              downloadAccountCredentials(result.rows);
              reportSuccess(
                `${result.batch.name} saved: ${result.summary.created} students created, ${result.summary.updated} updated.`,
              );
            });
          }}
        >
          <label className="tw-flex tw-flex-col tw-gap-2 tw-text-sm tw-font-medium">
            Programme
            <select
              required
              className={inputField}
              value={form.program || ""}
              disabled={busy || !programmes}
              onChange={(event) => {
                uploadVersion.current++;
                setForm({
                  ...form,
                  program: event.target.value,
                  rows: [],
                  filename: "",
                });
                setError("");
              }}
            >
              <option value="" disabled>
                {programmes ? "Select programme" : "Loading programmes..."}
              </option>
              {(programmes || []).map((item) => (
                <option key={item.program} value={item.program}>
                  {item.program}
                </option>
              ))}
            </select>
          </label>
          {programmes?.length === 0 && (
            <p className="tw-rounded-xl tw-bg-neutral-50 tw-p-4 tw-text-sm tw-text-neutral-600">
              Add a programme before creating a batch.{" "}
              <Link to="/admin/programmes">Open Programmes</Link>
            </p>
          )}
          <BatchYears
            program={form.program}
            semesters={Math.max(
              0,
              ...(programmes?.find((item) => item.program === form.program)
                ?.semesters || []),
            )}
            form={form}
            setForm={setForm}
            disabled={busy}
          />
          {form.start_year && (
            <p className="tw-m-0 tw-text-sm tw-text-neutral-600">
              Semester assigned:{" "}
              {((data?.settings.academic_year || new Date().getFullYear()) -
                Number(form.start_year)) *
                2 +
                (data?.settings.parity === "even" ? 2 : 1)}{" "}
              (based on the selected academic cycle).
            </p>
          )}
          <div className="tw-rounded-xl tw-border tw-border-dashed tw-border-neutral-300 tw-bg-neutral-50 tw-p-5">
            <label className="tw-flex tw-flex-col tw-gap-3 tw-text-sm tw-font-medium">
              <span className="tw-flex tw-items-center tw-gap-2">
                <Upload size={18} aria-hidden="true" /> Student spreadsheet
              </span>
              <input
                required
                key={form.program}
                type="file"
                accept=".csv,text/csv"
                className="tw-w-full tw-text-sm file:tw-mr-3 file:tw-rounded-lg file:tw-border-0 file:tw-bg-neutral-900 file:tw-px-3 file:tw-py-2 file:tw-text-white"
                disabled={busy || !form.program}
                onChange={async (event) => {
                  const version = ++uploadVersion.current;
                  const file = event.target.files?.[0];
                  setForm((current) => ({
                    ...current,
                    rows: [],
                    filename: "",
                  }));
                  setError("");
                  if (!file) return;
                  try {
                    if (!file.name.toLowerCase().endsWith(".csv"))
                      throw new Error(
                        "Save the student spreadsheet as CSV from Excel before uploading.",
                      );
                    const rows = parseCsv(await file.text(), {
                      columns: batchColumns,
                      requiredColumns: batchColumns,
                    });
                    if (version !== uploadVersion.current) return;
                    if (rows.length > 2000)
                      throw new Error("Upload at most 2,000 students at once.");
                    setForm((current) => ({
                      ...current,
                      rows,
                      filename: file.name,
                    }));
                  } catch (e) {
                    if (version === uploadVersion.current)
                      reportError(e.message);
                  }
                }}
              />
            </label>
            <p className="tw-mb-0 tw-mt-3 tw-text-xs tw-leading-5 tw-text-neutral-500">
              Upload name, email and roll_no only. Save Excel files as CSV.
              Programme and semester are assigned automatically. Up to 2,000
              students per upload.
            </p>
            <a
              className="tw-mt-2 tw-inline-block tw-text-sm tw-font-semibold tw-text-neutral-900 tw-underline"
              href={`${process.env.PUBLIC_URL || ""}/batch_import_template.csv`}
              download
            >
              Download batch template
            </a>
          </div>
          {form.rows?.length > 0 && (
            <p
              role="status"
              className="tw-rounded-xl tw-bg-neutral-50 tw-p-4 tw-text-sm tw-text-neutral-600"
            >
              {form.rows.length} students / {form.program} / {form.filename}
            </p>
          )}
        </form>
      </AdminModal>

      <AdminModal
        open={modal?.kind === "delete"}
        title="Delete batch?"
        onClose={close}
        busy={busy}
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={`${primaryButton} tw-border-red-600 tw-bg-red-600 hover:tw-bg-red-700`}
              disabled={busy || Number(modal?.batch?.students) > 0}
              onClick={() =>
                run(async () => {
                  await adminRequest(`batches/${modal.batch.id}`, "DELETE");
                  reportSuccess("Batch deleted.");
                })
              }
            >
              Delete batch
            </button>
          </>
        }
      >
        <p className="tw-text-sm tw-leading-6">{modal?.batch?.name}</p>
        <p className="tw-text-sm tw-leading-6 tw-text-neutral-600">
          Only empty batches can be deleted.{" "}
          {Number(modal?.batch?.students) > 0
            ? "This batch still contains students, so deletion is blocked."
            : "This permanently removes the empty batch."}
        </p>
      </AdminModal>

      <AdminModal
        open={modal?.kind === "edit"}
        title="Edit batch"
        subtitle={modal?.batch?.program}
        onClose={close}
        busy={busy}
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              form="batch-edit-form"
              type="submit"
              className={primaryButton}
              disabled={busy}
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <form
          id="batch-edit-form"
          className="tw-space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const result = await adminRequest(
                `batches/${modal.batch.id}`,
                "PATCH",
                {
                  start_year: Number(form.start_year),
                },
              );
              reportSuccess(`Batch updated for ${result.updated} students.`);
            });
          }}
        >
          <BatchYears
            program={modal?.batch?.program}
            semesters={modal?.batch?.max_semester}
            form={form}
            setForm={setForm}
            disabled={busy}
          />
          <p className="tw-mb-0 tw-text-sm tw-leading-6 tw-text-neutral-500">
            Changes apply to all students in this batch and preserve attendance.
          </p>
        </form>
      </AdminModal>

      <AdminModal
        open={modal?.kind === "details"}
        title={modal?.batch?.name || "Batch details"}
        subtitle="Students are assigned automatically from their academic records."
        onClose={close}
        wide
        footer={
          <>
            <Link
              to="/admin/students"
              className={secondaryButton}
              onClick={close}
            >
              Open Students
            </Link>
            <button className={primaryButton} onClick={close}>
              Done
            </button>
          </>
        }
      >
        {detailError ? (
          <p className="tw-text-sm tw-text-neutral-600">
            Could not load batch students.
            <button
              className="tw-border-0 tw-bg-transparent tw-font-semibold tw-text-neutral-800 tw-underline"
              onClick={() => setDetailAttempt((value) => value + 1)}
            >
              Retry
            </button>
          </p>
        ) : !details ? (
          <p
            role="status"
            className="tw-py-8 tw-text-center tw-text-neutral-500"
          >
            Loading students…
          </p>
        ) : (
          <>
            <div className="tw-mb-5 tw-flex tw-flex-wrap tw-gap-3 tw-text-xs tw-text-neutral-500">
              <span>{details.batch.program}</span>
              <span>{details.students.length} students</span>
            </div>
            <div className="tw-divide-y tw-divide-neutral-100">
              {details.students.length ? (
                details.students.map((student) => (
                  <div
                    key={student.id}
                    className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-3 tw-py-4"
                  >
                    <div>
                      <p className="tw-m-0 tw-text-sm tw-font-semibold">
                        {student.name}
                      </p>
                      <p className="tw-mb-0 tw-mt-1 tw-text-xs tw-text-neutral-500">
                        {student.roll_no} · {student.email}
                      </p>
                    </div>
                    <div className="tw-flex tw-items-center tw-gap-3 tw-text-xs">
                      <span className="tw-text-neutral-500">
                        Semester {student.semester}
                      </span>
                      <span
                        className={`tw-rounded-full tw-px-3 tw-py-1 tw-font-medium ${student.status === "passed" ? "tw-bg-neutral-100 tw-text-neutral-700" : "tw-bg-emerald-50 tw-text-emerald-800"}`}
                      >
                        {student.status === "passed" ? "Passed" : "Active"}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <p>No students remain in this batch.</p>
              )}
            </div>
          </>
        )}
      </AdminModal>

      <AdminModal
        open={modal?.kind === "upgrade"}
        role="alertdialog"
        title={
          modal?.batch ? `Upgrade ${modal.batch.name}?` : "Upgrade students?"
        }
        subtitle="Review the affected students before advancing the semester."
        onClose={close}
        busy={busy}
        footer={
          <>
            <button className={secondaryButton} disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={primaryButton}
              disabled={busy || !upgradeCount}
              onClick={() =>
                run(
                  async () => {
                    const result = await adminRequest("upgrade", "POST", {
                      batchId: modal.batch?.id || null,
                      revision: data.settings.revision,
                    });
                    reportSuccess(
                      `${result.upgraded} students upgraded; ${result.passed} marked passed.`,
                    );
                    return result;
                  },
                  (result, refreshed) => {
                    if (result.upgraded > 0 || result.passed > 0)
                      openCycle(refreshed.settings, true);
                  },
                )
              }
            >
              {busy ? "Upgrading…" : "Archive and upgrade"}
            </button>
          </>
        }
      >
        <div className="tw-grid tw-grid-cols-2 tw-gap-4">
          <div className="tw-rounded-xl tw-bg-neutral-50 tw-p-4">
            <p className="tw-m-0 tw-text-xs tw-text-neutral-500">
              Students affected
            </p>
            <p className="tw-mb-0 tw-mt-2 tw-text-2xl tw-font-semibold">
              {upgradeCount}
            </p>
          </div>
          <div className="tw-rounded-xl tw-bg-neutral-50 tw-p-4">
            <p className="tw-m-0 tw-text-xs tw-text-neutral-500">
              Completing programme
            </p>
            <p className="tw-mb-0 tw-mt-2 tw-text-2xl tw-font-semibold">
              {passingCount}
            </p>
          </div>
        </div>
        <div className="tw-my-5 tw-space-y-3">
          {upgradeBatches.map((batch) => (
            <div
              key={batch.id}
              className="tw-rounded-xl tw-border tw-border-solid tw-border-neutral-100 tw-p-3"
            >
              <div className="tw-flex tw-items-start tw-justify-between tw-gap-3 tw-text-sm">
                <span className="tw-font-semibold">{batch.name}</span>
                <span className="tw-shrink-0 tw-text-neutral-500">
                  {batch.eligible_students}{" "}
                  {batch.eligible_students === 1 ? "student" : "students"}
                </span>
              </div>
              <ul
                aria-label={`Semester changes for ${batch.name}`}
                className="tw-mb-0 tw-mt-3 tw-list-none tw-space-y-2 tw-p-0"
              >
                {(batch.semester_changes || []).map((change) => (
                  <li
                    key={change.from_semester}
                    className="tw-flex tw-flex-wrap tw-items-center tw-justify-between tw-gap-2 tw-text-xs tw-text-neutral-600"
                  >
                    <span className="tw-inline-flex tw-items-center tw-gap-2">
                      <span>Semester {change.from_semester}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                      <span className="tw-sr-only">to</span>
                      <span
                        className={
                          change.to_semester === null
                            ? "tw-font-semibold tw-text-emerald-800"
                            : "tw-font-semibold tw-text-neutral-900"
                        }
                      >
                        {change.to_semester === null
                          ? "Passed"
                          : `Semester ${change.to_semester}`}
                      </span>
                    </span>
                    {batch.semester_changes.length > 1 && (
                      <span>
                        {change.students}{" "}
                        {change.students === 1 ? "student" : "students"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="tw-mb-0 tw-flex tw-gap-3 tw-rounded-xl tw-border tw-border-solid tw-border-amber-200 tw-bg-amber-50 tw-p-4 tw-text-sm tw-leading-6 tw-text-amber-900">
          <AlertTriangle
            size={20}
            aria-hidden="true"
            className="tw-mt-1 tw-shrink-0"
          />
          This saves semester totals and retains dated attendance until students
          pass. Dated attendance is permanently deleted only for passed
          students. Final-semester students become passed. Each student advances
          once per academic cycle. This action cannot be undone.
        </p>
      </AdminModal>
    </section>
  );
}
