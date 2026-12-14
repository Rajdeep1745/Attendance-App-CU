import { useContext } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import AlertContext from "../../context/alert/AlertContext";
import { renderWithAlerts } from "../testUtils";

function Alerts() {
  const { showAlert } = useContext(AlertContext);
  return (
    <>
      <button
        onClick={() => showAlert("Saved", "First notification", "success")}
      >
        First alert
      </button>
      <button
        onClick={() => showAlert("Error", "Latest notification", "danger")}
      >
        Second alert
      </button>
    </>
  );
}

afterEach(() => jest.useRealTimers());
test("replacing an alert resets the global dismissal timer", () => {
  jest.useFakeTimers();
  renderWithAlerts(<Alerts />);
  fireEvent.click(screen.getByRole("button", { name: "First alert" }));
  expect(screen.getByRole("status")).toHaveClass("toast-success");
  act(() => jest.advanceTimersByTime(1400));
  fireEvent.click(screen.getByRole("button", { name: "Second alert" }));
  act(() => jest.advanceTimersByTime(100));
  expect(screen.getByRole("alert")).toHaveTextContent("Latest notification");
  expect(screen.getByRole("alert")).toHaveClass("toast-danger");
  act(() => jest.advanceTimersByTime(1400));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
