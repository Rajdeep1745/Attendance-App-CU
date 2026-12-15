// DayPicker's CSS export is handled by webpack; Jest only needs the component behavior.
jest.mock("react-day-picker/dist/style.css", () => ({}), { virtual: true });
jest.mock("date-fns/locale", () =>
  jest.requireActual("../../../node_modules/date-fns/locale.cjs"),
);
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import PremiumDatePicker from "../../components/premiumDatePicker/PremiumDatePicker";

afterEach(() => jest.restoreAllMocks());
test("dates before the semester boundary are disabled in the actual calendar", () => {
  render(
    <PremiumDatePicker
      value="2026-12-15"
      minDate="2026-12-10"
      maxDate="2026-12-15"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "15-12-2026" }));
  expect(
    screen.getByRole("button", { name: /December 9th, 2026/ }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: /December 10th, 2026/ }),
  ).toBeEnabled();
});
test("recorded-date popup stays inside the viewport when neither side has enough room", async () => {
  const previousHeight = window.innerHeight;
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: 800,
  });
  const nativeRect = HTMLElement.prototype.getBoundingClientRect;
  jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function () {
      return this.classList.contains("premium-date-picker-trigger")
        ? {
            top: 400,
            bottom: 456,
            left: 40,
            right: 280,
            height: 56,
            width: 240,
            x: 40,
            y: 400,
          }
        : nativeRect.call(this);
    });
  jest
    .spyOn(HTMLElement.prototype, "offsetHeight", "get")
    .mockImplementation(function () {
      return this.classList.contains("premium-date-picker-popover") ? 426 : 0;
    });
  try {
    render(
      <PremiumDatePicker
        value="2026-12-15"
        maxDate="2026-12-15"
        recordedDates={["2026-12-03"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "15-12-2026" }));
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Date picker" })).toHaveStyle({
        top: "362px",
      }),
    );
    expect(
      screen.getByRole("button", {
        name: /December 3rd, 2026, class recorded/,
      }),
    ).toBeInTheDocument();
  } finally {
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: previousHeight,
    });
  }
});
