import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import AdminDashboard from "../../app/admin/AdminDashboard";
jest.mock("../../app/admin/AdminBatches", () => () => <div>Progression</div>);
afterEach(() => jest.restoreAllMocks());
test("dashboard counts active students only", async () => {
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith("students")
        ? { students: [{ status: "active" }, { status: "passed" }] }
        : url.endsWith("teachers")
          ? { teachers: [] }
          : { subjects: [] },
  }));
  render(<AdminDashboard />);
  const card = screen.getByText("Active students").closest(".admin-stat-card");
  await waitFor(() =>
    expect(card.querySelector(".admin-stat-value")).toHaveTextContent("1"),
  );
});
