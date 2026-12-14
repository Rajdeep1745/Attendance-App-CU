import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import YearPicker from "../../app/admin/YearPicker";

test("year calendar selects a year, enforces bounds and restores focus on Escape", () => {
  const change = jest.fn();
  render(
    <YearPicker
      label="Start year"
      value="2024"
      min={2024}
      max={2030}
      onChange={change}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Start year 2024" });
  fireEvent.click(trigger);
  const calendar = within(
    screen.getByRole("group", { name: "Start year calendar" }),
  );
  expect(calendar.getByRole("button", { name: "2023" })).toBeDisabled();
  fireEvent.click(calendar.getByRole("button", { name: "2025" }));
  expect(change).toHaveBeenCalledWith("2025");
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(screen.queryByRole("group")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
