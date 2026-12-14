import { renderWithAlerts as render } from "../testUtils";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import AdminProgrammes from "../../app/admin/AdminProgrammes";

afterEach(() => jest.restoreAllMocks());
const initial = [
  {
    program: "B.Tech",
    semesters: [1, 2, 3, 4, 5, 6, 7, 8],
    students: 12,
    subjects: 8,
  },
];

test("programme list supports adding and renaming through dialogs", async () => {
  let programmes = initial;
  const saved = [];
  global.fetch = jest.fn(async (url, options) => {
    if (options.method !== "GET") {
      const body = JSON.parse(options.body);
      saved.push({ url, body });
      programmes = [
        {
          ...initial[0],
          program: body.program,
          semesters: Array.from({ length: body.semesters }, (_, i) => i + 1),
        },
      ];
      return { ok: true, json: async () => body };
    }
    return { ok: true, json: async () => ({ programmes }) };
  });
  render(<AdminProgrammes />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit B.Tech" }));
  fireEvent.change(screen.getByLabelText("Programme name"), {
    target: { value: "B.E." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save programme" }));
  await screen.findByText("B.E. updated.");
  expect(screen.getByRole("status")).toHaveClass(
    "toast-alert",
    "toast-success",
  );
  expect(saved[0]).toMatchObject({
    url: expect.stringContaining("programmes/B.Tech"),
    body: { program: "B.E.", semesters: 8 },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add programme" }));
  fireEvent.change(screen.getByLabelText("Programme name"), {
    target: { value: "M.Tech" },
  });
  fireEvent.change(screen.getByLabelText("Number of semesters"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save programme" }));
  await screen.findByText("M.Tech added.");
  expect(saved[1].body).toEqual({ program: "M.Tech", semesters: 4 });
});

test("programme conflicts preserve the editor and show a standard error", async () => {
  global.fetch = jest.fn(async (_url, options) =>
    options.method === "PATCH"
      ? {
          ok: false,
          json: async () => ({
            error: "Semesters currently in use cannot be removed.",
          }),
        }
      : { ok: true, json: async () => ({ programmes: initial }) },
  );
  render(<AdminProgrammes />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit B.Tech" }));
  fireEvent.change(screen.getByLabelText("Number of semesters"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save programme" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "cannot be removed",
  );
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Save programme" }),
    ).toBeEnabled(),
  );
});

test("programme deletion uses a confirmation and preserves conflicts", async () => {
  global.fetch = jest.fn(async (_url, options) =>
    options.method === "DELETE"
      ? {
          ok: false,
          json: async () => ({ error: "Programme still has students." }),
        }
      : { ok: true, json: async () => ({ programmes: initial }) },
  );
  render(<AdminProgrammes />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete B.Tech" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("cannot be deleted");
  expect(
    global.fetch.mock.calls.some(([, opts]) => opts.method === "DELETE"),
  ).toBe(false);
  fireEvent.click(
    screen.getByRole("button", { name: "Delete programme", exact: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "still has students",
  );
});
