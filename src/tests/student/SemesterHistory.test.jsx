import { fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import SemesterHistory from "../../app/student/SemesterHistory";
import { renderWithAlerts } from "../testUtils";

afterEach(() => jest.restoreAllMocks());
test("history errors use the global alert and retain a retry control", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "History unavailable" }),
    })
    .mockResolvedValue({
      ok: true,
      json: async () => ({ status: "passed", program: "B.Tech", history: [] }),
    });
  renderWithAlerts(<SemesterHistory />);
  expect(await screen.findByRole("alert")).toHaveClass(
    "toast-alert",
    "toast-danger",
  );
  expect(screen.getByRole("alert")).toHaveTextContent("History unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("heading", { name: "Semester attendance history" }),
  ).toBeInTheDocument();
});
