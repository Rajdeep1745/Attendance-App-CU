import "@testing-library/jest-dom";
import { AlertTestProvider } from "../testUtils";
import { act, renderHook, waitFor, screen } from "@testing-library/react";
import useRecordedClassDates from "../../hooks/useRecordedClassDates";

afterEach(() => jest.restoreAllMocks());
test("class dates include zero-attendance classes and can refresh after saving", async () => {
  let rows = [{ date: "2026-12-01", attendance_percentage: 0 }];
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => rows }));
  const { result } = renderHook(() => useRecordedClassDates("subject-1"), {
    wrapper: AlertTestProvider,
  });
  await waitFor(() => expect(result.current.dates).toEqual(["2026-12-01"]));
  rows = [...rows, { date: "2026-12-02", attendance_percentage: 100 }];
  act(() => result.current.refresh());
  await waitFor(() =>
    expect(result.current.dates).toEqual(["2026-12-01", "2026-12-02"]),
  );
});

test("calendar request failures use the project's global error alert", async () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    json: async () => ({ error: "Offline" }),
  }));
  const { result } = renderHook(() => useRecordedClassDates("subject-1"), {
    wrapper: AlertTestProvider,
  });
  expect(await screen.findByRole("alert")).toHaveClass(
    "toast-alert",
    "toast-danger",
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Class-date highlights could not load",
  );
  expect(result.current.loading).toBe(false);
});
