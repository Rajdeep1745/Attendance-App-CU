import { renderWithAlerts as render } from "../testUtils";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
jest.mock(
  "react-router-dom",
  () => ({
    Link: ({ children, to }) => <a href={to}>{children}</a>,
  }),
  { virtual: true },
);
import AdminBatches from "../../app/admin/AdminBatches";

function chooseYear(label, year) {
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(`^${label}`) }),
  );
  let calendar = within(
    screen.getByRole("group", { name: `${label} calendar` }),
  );
  if (!calendar.queryByRole("button", { name: String(year), exact: true })) {
    fireEvent.click(
      calendar.getByRole("button", {
        name: `Next years for ${label.toLowerCase()}`,
      }),
    );
    calendar = within(screen.getByRole("group", { name: `${label} calendar` }));
  }
  fireEvent.click(
    calendar.getByRole("button", { name: String(year), exact: true }),
  );
}

const initial = {
  current_year: 2026,
  settings: { parity: null, revision: 0, academic_year: 2026 },
  batches: [
    {
      id: "batch-1",
      name: "B.Tech 2024-28",
      program: "B.Tech",
      last_revision: 0,
      start_year: 2024,
      end_year: 2028,
      max_semester: 8,
      eligible_students: 0,
      final_students: 0,
      students: 12,
      active_students: 12,
      semesters: [1],
      semester_changes: [],
    },
  ],
  unassigned: 2,
};

beforeEach(() => {
  localStorage.setItem("adminToken", "test-token");
});
afterEach(() => {
  jest.restoreAllMocks();
});

test("upgrades stay disabled until parity is saved and require confirmation", async () => {
  let state = initial;
  global.fetch = jest.fn(async (_url, options) => {
    if (options.method === "PATCH") {
      state = {
        ...initial,
        settings: { parity: "even", revision: 1, academic_year: 2026 },
        batches: initial.batches.map((batch) => ({
          ...batch,
          eligible_students: 12,
          semester_changes: [
            { from_semester: 1, to_semester: 2, students: 12 },
          ],
        })),
      };
      return { ok: true, json: async () => state.settings };
    }
    if (_url.endsWith("upgrade")) {
      return { ok: true, json: async () => ({ upgraded: 12, passed: 0 }) };
    }
    return { ok: true, json: async () => state };
  });
  render(<AdminBatches dashboard />);
  const upgrade = await screen.findByRole("button", {
    name: "Upgrade students",
  });
  expect(upgrade).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Change cycle" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Active semesters" }), {
    target: { value: "even" },
  });
  fireEvent.change(screen.getByLabelText("Semester start month (required)"), {
    target: { value: "2026-12" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save cycle" }));
  await waitFor(() => expect(upgrade).toBeEnabled());
  fireEvent.click(upgrade);
  expect(screen.getByRole("alertdialog")).toHaveTextContent(
    "retains dated attendance until students pass",
  );
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith("upgrade"))).toBe(
    false,
  );
  fireEvent.click(screen.getByRole("button", { name: "Archive and upgrade" }));
  await screen.findByText("12 students upgraded; 0 marked passed.");
  expect(
    screen
      .getByText("12 students upgraded; 0 marked passed.")
      .closest('[role="status"]'),
  ).toHaveClass("toast-alert", "toast-success");
  const [, options] = global.fetch.mock.calls.find(([url]) =>
    url.endsWith("upgrade"),
  );
  expect(JSON.parse(options.body)).toEqual({ batchId: null, revision: 1 });
  expect(
    screen.getByRole("dialog", { name: "Change academic cycle" }),
  ).toBeInTheDocument();
  expect(
    screen.getByLabelText("Semester start month (required)"),
  ).toBeInTheDocument();
});

test("failed progression requests show an error and can be retried", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Service unavailable" }),
    })
    .mockResolvedValue({ ok: true, json: async () => initial });
  render(<AdminBatches dashboard />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Service unavailable",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("button", { name: "Upgrade students" }),
  ).toBeDisabled();
});

test("a new cycle can defer its month and resume after the upgrade prompt is cancelled", async () => {
  let state = {
    ...initial,
    settings: {
      parity: "even",
      revision: 1,
      academic_year: 2026,
      start_month: "2027-01",
    },
  };
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === "PATCH") {
      const body = JSON.parse(options.body);
      state = {
        ...state,
        settings: {
          ...body,
          revision: 2,
          start_month: body.start_month || null,
          requires_upgrade: !body.start_month,
        },
        batches: state.batches.map((batch) => ({
          ...batch,
          eligible_students: body.start_month ? 0 : 12,
        })),
      };
      return { ok: true, json: async () => state.settings };
    }
    if (url.endsWith("upgrade")) {
      state = {
        ...state,
        settings: { ...state.settings, requires_upgrade: false },
        batches: state.batches.map((batch) => ({
          ...batch,
          eligible_students: 0,
        })),
      };
      return { ok: true, json: async () => ({ upgraded: 12, passed: 0 }) };
    }
    return { ok: true, json: async () => state };
  });
  render(<AdminBatches dashboard />);
  fireEvent.click(await screen.findByRole("button", { name: "Change cycle" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Active semesters" }), {
    target: { value: "odd" },
  });
  expect(screen.getByLabelText("Semester start month (optional)")).toHaveValue(
    "",
  );
  fireEvent.click(screen.getByRole("button", { name: "Save cycle" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Upgrade students" }),
    ).toBeEnabled(),
  );
  const cycleRequest = global.fetch.mock.calls.find(
    ([, options]) => options.method === "PATCH",
  );
  expect(JSON.parse(cycleRequest[1].body)).not.toHaveProperty("start_month");
  fireEvent.click(screen.getByRole("button", { name: "Upgrade students" }));
  fireEvent.click(screen.getByRole("button", { name: "Archive and upgrade" }));
  await screen.findByRole("button", { name: "Save start month" });
  expect(
    screen.getByRole("button", { name: "Save start month" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByText(/Attendance is paused until/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Set start month" }));
  fireEvent.change(screen.getByLabelText("Semester start month (required)"), {
    target: { value: "2027-07" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save start month" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(
    screen.queryByText(/Attendance is paused until/),
  ).not.toBeInTheDocument();
  const lastPatch = global.fetch.mock.calls
    .filter(([, options]) => options.method === "PATCH")
    .pop();
  expect(JSON.parse(lastPatch[1].body)).toEqual({
    parity: "odd",
    academic_year: 2026,
    revision: 2,
    start_month: "2027-07",
  });
});

test("start month can be changed without upgrading students", async () => {
  let state = {
    ...initial,
    settings: {
      parity: "odd",
      revision: 2,
      academic_year: 2027,
      start_month: "2027-07",
      requires_upgrade: false,
    },
  };
  global.fetch = jest.fn(async (_url, options) => {
    if (options.method === "PATCH") {
      state = {
        ...state,
        settings: { ...state.settings, ...JSON.parse(options.body) },
      };
      return { ok: true, json: async () => state.settings };
    }
    return { ok: true, json: async () => state };
  });
  render(<AdminBatches dashboard />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Edit start month" }),
  );
  expect(
    screen.getByRole("button", { name: "Upgrade students" }),
  ).toBeDisabled();
  expect(screen.getByLabelText("Academic starting year")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Semester start month (required)"), {
    target: { value: "2027-08" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save start month" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByText(/Attendance starts 2027-08/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Change cycle" }));
  expect(screen.getByLabelText("Semester start month (required)")).toHaveValue(
    "2027-08",
  );
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith("upgrade"))).toBe(
    false,
  );
});

test("an incoming month is editable before upgrading and remains paused", async () => {
  let state = {
    ...initial,
    settings: {
      parity: "even",
      revision: 1,
      academic_year: 2026,
      start_month: "2027-01",
      requires_upgrade: false,
    },
  };
  global.fetch = jest.fn(async (_url, options) => {
    if (options.method === "PATCH") {
      state = {
        ...state,
        settings: {
          ...JSON.parse(options.body),
          revision: 2,
          requires_upgrade: true,
        },
        batches: state.batches.map((batch) => ({
          ...batch,
          eligible_students: 12,
        })),
      };
      return { ok: true, json: async () => state.settings };
    }
    return { ok: true, json: async () => state };
  });
  render(<AdminBatches dashboard />);
  fireEvent.click(await screen.findByRole("button", { name: "Change cycle" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Active semesters" }), {
    target: { value: "odd" },
  });
  fireEvent.change(screen.getByLabelText("Semester start month (optional)"), {
    target: { value: "2027-07" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save cycle" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(
    screen.getByText(/Attendance is paused until students are upgraded/),
  ).toBeInTheDocument();
  const firstPatch = global.fetch.mock.calls.find(
    ([, options]) => options.method === "PATCH",
  );
  expect(JSON.parse(firstPatch[1].body)).toMatchObject({
    parity: "odd",
    start_month: "2027-07",
  });
  fireEvent.click(screen.getByRole("button", { name: "Edit start month" }));
  fireEvent.change(screen.getByLabelText("Semester start month (required)"), {
    target: { value: "2027-08" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save start month" }));
  await screen.findByText(
    "Semester start month saved. Upgrade students to enable attendance.",
  );
  expect(screen.getByText(/Attendance starts 2027-08/)).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith("upgrade"))).toBe(
    false,
  );
});

test("an unsuccessful upgrade does not open the start-month modal", async () => {
  const state = {
    ...initial,
    settings: {
      parity: "odd",
      revision: 2,
      academic_year: 2027,
      start_month: null,
    },
    batches: initial.batches.map((batch) => ({
      ...batch,
      eligible_students: 12,
    })),
  };
  global.fetch = jest.fn(async (url, options) =>
    options.method === "POST"
      ? { ok: false, json: async () => ({ error: "Upgrade failed" }) }
      : { ok: true, json: async () => state },
  );
  render(<AdminBatches dashboard />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Upgrade students" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Archive and upgrade" }));
  await screen.findByText("Upgrade failed");
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Save start month" }),
  ).not.toBeInTheDocument();
});

test("batches are automatically managed and corrections use an edit dialog", async () => {
  let saved;
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === "PATCH") {
      saved = JSON.parse(options.body);
      return { ok: true, json: async () => ({ updated: 12 }) };
    }
    return { ok: true, json: async () => initial };
  });
  render(<AdminBatches />);
  await screen.findByRole("button", { name: "Edit B.Tech 2024-28" });
  expect(screen.getByRole("button", { name: "Add batch" })).toBeInTheDocument();
  expect(
    screen.queryByText("Assign students to a batch"),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit B.Tech 2024-28" }));
  expect(
    screen.getByRole("dialog", { name: "Edit batch" }),
  ).toBeInTheDocument();
  chooseYear("Start year", 2025);
  expect(
    screen.queryByRole("button", { name: /^End year/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("B.Tech 2025-29")).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Batch name" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText("Third-semester year"),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByText("Batch updated for 12 students.");
  expect(saved).toEqual({
    start_year: 2025,
  });
});

test("batch rows show one status without cohort dates or semester readiness text", async () => {
  const state = {
    ...initial,
    batches: [
      initial.batches[0],
      {
        ...initial.batches[0],
        id: "batch-2",
        name: "B.Tech 2020-24",
        students: 6,
        active_students: 0,
        semesters: null,
      },
    ],
  };
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => state });
  render(<AdminBatches />);
  const activeRow = (
    await screen.findByRole("heading", { name: "B.Tech 2024-28" })
  ).closest("article");
  const passedRow = screen
    .getByRole("heading", { name: "B.Tech 2020-24" })
    .closest("article");
  expect(within(activeRow).getByText("12 active")).toBeInTheDocument();
  expect(within(activeRow).queryByText(/passed/i)).not.toBeInTheDocument();
  expect(within(passedRow).getByText("6 passed")).toBeInTheDocument();
  expect(within(passedRow).queryByText(/active/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Third semester in/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Current semesters/)).not.toBeInTheDocument();
  expect(screen.queryByText(/ready to advance/i)).not.toBeInTheDocument();
});

test("upgrade review shows each eligible semester change and final-semester completion", async () => {
  const state = {
    ...initial,
    settings: { parity: "odd", revision: 2, academic_year: 2026 },
    batches: [
      {
        ...initial.batches[0],
        eligible_students: 12,
        final_students: 2,
        semester_changes: [
          { from_semester: 2, to_semester: 3, students: 10 },
          { from_semester: 8, to_semester: null, students: 2 },
        ],
      },
    ],
  };
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => state });
  render(<AdminBatches dashboard />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Upgrade students" }),
  );
  const changes = within(screen.getByRole("alertdialog")).getByRole("list", {
    name: "Semester changes for B.Tech 2024-28",
  });
  expect(within(changes).getByText("Semester 2")).toBeInTheDocument();
  expect(within(changes).getByText("Semester 3")).toBeInTheDocument();
  expect(within(changes).getByText("Semester 8")).toBeInTheDocument();
  expect(within(changes).getByText("Passed")).toBeInTheDocument();
  expect(within(changes).getByText("10 students")).toBeInTheDocument();
  expect(within(changes).getByText("2 students")).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith("upgrade"))).toBe(
    false,
  );
});

test("batch creation previews the shared student template and keeps errors in the dialog", async () => {
  global.fetch = jest.fn(async (url, options) =>
    options.method === "POST"
      ? {
          ok: false,
          json: async () => ({ error: "Row 2: Email address is not valid." }),
        }
      : {
          ok: true,
          json: async () =>
            url.endsWith("programmes")
              ? {
                  programmes: [
                    { program: "B.Tech", semesters: [1, 2, 3, 4, 5, 6, 7, 8] },
                  ],
                }
              : {
                  ...initial,
                  settings: {
                    ...initial.settings,
                    parity: "even",
                    start_month: "2027-01",
                  },
                },
        },
  );
  render(<AdminBatches />);
  fireEvent.click(await screen.findByRole("button", { name: "Add batch" }));
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Programme" })).toBeEnabled(),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Programme" }), {
    target: { value: "B.Tech" },
  });
  expect(screen.getByRole("button", { name: "Create batch" })).toBeDisabled();
  chooseYear("Start year", 2026);
  expect(
    screen.queryByRole("button", { name: /^End year/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText("B.Tech 2026-30", { selector: "p" }),
  ).toBeInTheDocument();
  const file = new File([], "students.csv", { type: "text/csv" });
  file.text = async () => "name,email,roll_no\nStudent,invalid,1";
  fireEvent.change(screen.getByLabelText("Student spreadsheet"), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Create batch" })).toBeEnabled(),
  );
  expect(screen.getByRole("dialog")).not.toHaveTextContent(/third.semester/i);
  fireEvent.click(screen.getByRole("button", { name: "Create batch" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Row 2");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  const [, options] = global.fetch.mock.calls.find(
    ([, opts]) => opts.method === "POST",
  );
  expect(JSON.parse(options.body)).not.toHaveProperty("end_year");
  expect(JSON.parse(options.body)).toMatchObject({
    program: "B.Tech",
    start_year: 2026,
    students: [{ name: "Student", email: "invalid", roll_no: "1" }],
  });
});

test("batch deletion is blocked for students and available for empty batches", async () => {
  let state = {
    ...initial,
    batches: [
      initial.batches[0],
      {
        ...initial.batches[0],
        id: "empty",
        name: "B.Tech 2020-24",
        students: 0,
        active_students: 0,
      },
    ],
  };
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === "DELETE") {
      state = {
        ...state,
        batches: state.batches.filter((b) => b.id !== "empty"),
      };
      return { ok: true, json: async () => ({}) };
    }
    return { ok: true, json: async () => state };
  });
  render(<AdminBatches />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete B.Tech 2024-28" }),
  );
  expect(
    screen.getByRole("button", { name: "Delete batch", exact: true }),
  ).toBeDisabled();
  expect(screen.getByRole("dialog")).toHaveTextContent("deletion is blocked");
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete B.Tech 2020-24" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Delete batch", exact: true }),
  );
  await screen.findByText("Batch deleted.");
  expect(
    screen.queryByRole("heading", { name: "B.Tech 2020-24" }),
  ).not.toBeInTheDocument();
});
