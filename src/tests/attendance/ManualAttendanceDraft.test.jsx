import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ManualAttendancePanel from "../../components/manualAttendance/ManualAttendancePanel";
import {
  attendanceScope,
  readAttendanceDraft,
  saveAttendanceDraft,
  clearAttendanceDraft,
} from "../../utils/attendanceDrafts";

jest.mock("../../hooks/useRecordedClassDates", () => () => ({
  dates: [],
  loading: false,
  error: "",
  refresh: jest.fn(),
}));
jest.mock(
  "../../components/premiumDatePicker/PremiumDatePicker",
  () =>
    ({ value, onChange, minDate, maxDate, disabled }) => (
      <input
        type="date"
        aria-label="Attendance date"
        value={value}
        min={minDate}
        max={maxDate}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    ),
);
const roster = [{ id: "student-1", name: "Student One", roll: "001" }];
const rules = { revision: 4, start_date: "1900-01-01" };
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const json = (data, ok = true) => ({ ok, json: async () => data });
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("token", "test-token");
  localStorage.setItem("user", JSON.stringify({ id: "teacher-1" }));
});
afterEach(() => jest.restoreAllMocks());

test("a failed submission survives reopening offline and clears only after a successful retry", async () => {
  let online = true;
  let fails = true;
  const submitted = [];
  global.fetch = jest.fn(async (url, options) => {
    if (!online) throw new Error("Offline");
    if (url.endsWith("/rules")) return json(rules);
    if (options?.method === "POST") {
      submitted.push(JSON.parse(options.body));
      return fails
        ? json({ error: "Server unavailable" }, false)
        : json({ message: "Saved" });
    }
    return json([]);
  });
  const first = render(
    <ManualAttendancePanel subjectId="CS2" students={roster} />,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Submit Attendance" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Student One: Absent" }));
  expect(readAttendanceDraft(attendanceScope("CS2")).marks).toEqual({
    "student-1": true,
  });
  fireEvent.click(screen.getByRole("button", { name: "Submit Attendance" }));
  await screen.findByText(/Server unavailable/);
  first.unmount();
  online = false;
  render(<ManualAttendancePanel subjectId="CS2" students={[]} />);
  await screen.findByRole("button", { name: "Student One: Present" });
  expect(screen.getByText(/Draft saved on this device/)).toBeInTheDocument();
  online = true;
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Submit Attendance" }));
  await waitFor(() =>
    expect(readAttendanceDraft(attendanceScope("CS2"))).toBeNull(),
  );
  expect(submitted).toHaveLength(2);
  expect(submitted[1].attendance).toEqual([
    { student_id: "student-1", present: true },
  ]);
  expect(submitted[1].termRevision).toBe(4);
});

test("the original draft date is recovered rather than silently using today", async () => {
  saveAttendanceDraft(attendanceScope("CS2"), {
    date: "2020-01-02",
    rules,
    roster,
    marks: { "student-1": true },
  });
  global.fetch = jest.fn(async () => json(rules));
  render(<ManualAttendancePanel subjectId="CS2" students={roster} />);
  await screen.findByRole("button", { name: "Student One: Present" });
  expect(screen.getByLabelText("Attendance date")).toHaveValue("2020-01-02");
});

test("a date before the boundary cannot be edited or submitted", async () => {
  global.fetch = jest.fn(async (url) =>
    url.endsWith("/rules")
      ? json({ revision: 4, start_date: today() })
      : json([]),
  );
  render(<ManualAttendancePanel subjectId="CS2" students={roster} />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Submit Attendance" }),
    ).toBeEnabled(),
  );
  fireEvent.change(screen.getByLabelText("Attendance date"), {
    target: { value: "1900-01-01" },
  });
  await screen.findByText(/Attendance cannot be before/);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Submit Attendance" }),
    ).toBeDisabled(),
  );
  expect(
    screen.getByRole("button", { name: "Mark All Present" }),
  ).toBeDisabled();
  expect(
    global.fetch.mock.calls.some(([, options]) => options?.method === "POST"),
  ).toBe(false);
});

test("fresh boundary checks reject an invalid draft without issuing a POST", async () => {
  let changed = false;
  global.fetch = jest.fn(async (url) =>
    url.endsWith("/rules")
      ? json({
          ...rules,
          start_date: changed ? "2199-01-01" : rules.start_date,
        })
      : json([]),
  );
  render(<ManualAttendancePanel subjectId="CS2" students={roster} />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Submit Attendance" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Mark All Present" }));
  changed = true;
  fireEvent.click(screen.getByRole("button", { name: "Submit Attendance" }));
  await screen.findByText(/Your marks are kept/);
  expect(
    global.fetch.mock.calls.some(([, options]) => options?.method === "POST"),
  ).toBe(false);
  expect(readAttendanceDraft(attendanceScope("CS2")).marks["student-1"]).toBe(
    true,
  );
});

test("drafts cannot leak between teachers, subjects or semester cycles", async () => {
  const originalScope = attendanceScope("CS2");
  const draft = saveAttendanceDraft(originalScope, {
    date: today(),
    rules,
    roster,
    marks: { "student-1": true },
  });
  expect(readAttendanceDraft(attendanceScope("CS3"))).toBeNull();
  localStorage.setItem("user", JSON.stringify({ id: "teacher-2" }));
  expect(readAttendanceDraft(attendanceScope("CS2"))).toBeNull();
  localStorage.setItem("user", JSON.stringify({ id: "teacher-1" }));
  global.fetch = jest.fn(async (url) =>
    url.endsWith("/rules") ? json({ ...rules, revision: 5 }) : json([]),
  );
  render(<ManualAttendancePanel subjectId="CS2" students={roster} />);
  await screen.findByText(/earlier semester/);
  expect(
    screen.getByRole("button", { name: "Student One: Absent" }),
  ).toBeInTheDocument();
  const newer = saveAttendanceDraft(originalScope, {
    date: today(),
    rules,
    roster,
    marks: { "student-1": false },
  });
  clearAttendanceDraft(draft);
  expect(readAttendanceDraft(originalScope).id).toBe(newer.id);
});

test("storage failures are reported without losing the in-memory marks", async () => {
  global.fetch = jest.fn(async (url) =>
    url.endsWith("/rules") ? json(rules) : json([]),
  );
  render(<ManualAttendancePanel subjectId="CS2" students={roster} />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Submit Attendance" }),
    ).toBeEnabled(),
  );
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage full");
  });
  fireEvent.click(screen.getByRole("button", { name: "Mark All Present" }));
  expect(
    screen.getByRole("button", { name: "Student One: Present" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/Local storage is unavailable/)).toBeInTheDocument();
  expect(
    screen.queryByText(/Draft saved on this device/),
  ).not.toBeInTheDocument();
});
