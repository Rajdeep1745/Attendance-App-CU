// CRA's Jest resolver selects the ESM locale barrel; use the equivalent CJS build in tests.
jest.mock("date-fns/locale", () =>
  jest.requireActual("../../../node_modules/date-fns/locale.cjs"),
);
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import RecordedClassCalendar from "../../components/premiumDatePicker/RecordedClassCalendar";

test("recorded class dates are identified accessibly and unrecorded dates stay selectable", () => {
  const select = jest.fn();
  render(
    <RecordedClassCalendar
      mode="single"
      month={new Date(2026, 11, 1)}
      recordedDates={["2026-12-01", "2026-12-03"]}
      onSelect={select}
    />,
  );
  expect(
    screen.getByRole("button", { name: /December 1st, 2026, class recorded/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("Underlined dates")).toBeInTheDocument();
  const other = screen.getByRole("button", { name: /December 2nd, 2026/ });
  expect(other).not.toHaveAccessibleName(/class recorded/);
  fireEvent.click(other);
  expect(select.mock.calls[0][0]).toEqual(new Date(2026, 11, 2));
});

test("class-date loading and error states allow retry without restricting the calendar", () => {
  const retry = jest.fn();
  const view = render(
    <RecordedClassCalendar
      mode="single"
      recordedDates={[]}
      classDatesLoading
    />,
  );
  expect(screen.getByText("Loading class dates...")).toHaveAttribute(
    "role",
    "status",
  );
  view.rerender(
    <RecordedClassCalendar
      mode="single"
      recordedDates={[]}
      classDatesError="Offline"
      onRetryClassDates={retry}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry class dates" }));
  expect(retry).toHaveBeenCalledTimes(1);
});
