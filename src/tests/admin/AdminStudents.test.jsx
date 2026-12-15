import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import AlertContext from "../../context/alert/AlertContext";
import AdminStudents from "../../app/admin/AdminStudents";

afterEach(() => jest.restoreAllMocks());

test("editing student academic details does not expose or submit the cohort anchor", async () => {
  const student = {
    id: "student-1",
    name: "Student One",
    email: "one@example.test",
    roll_no: "001",
    program: "B.Tech",
    semester: 3,
    batch_id: "batch-1",
    batch_name: "B.Tech 2024-28",
  };
  let saved;
  global.fetch = jest.fn(async (url, options) => {
    if (options?.method === "PATCH") {
      saved = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({ student: { ...student, ...saved } }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("academic/options")
          ? {
              programmes: [
                { program: "B.Tech", semesters: [1, 2, 3, 4, 5, 6, 7, 8] },
              ],
            }
          : url.endsWith("progression")
            ? {
                batches: [
                  {
                    id: "batch-1",
                    name: "B.Tech 2024-28",
                    program: "B.Tech",
                    semesters: [3],
                    active_students: 1,
                  },
                ],
              }
            : { students: [student] },
    };
  });
  render(
    <AlertContext.Provider value={{ showAlert: jest.fn() }}>
      <AdminStudents />
    </AlertContext.Provider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  expect(
    screen.getByRole("heading", { name: "Edit Student" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Third.semester year/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saved).toEqual({
      roll_no: "001",
      program: "B.Tech",
      semester: 3,
      batch_id: "batch-1",
    }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Edit Student" }),
    ).not.toBeInTheDocument(),
  );
});

test("student export includes the existing batch name without the retired year", async () => {
  const student = {
    id: "student-1",
    name: "Student One",
    email: "one@example.test",
    department: "CSE",
    institution: "College",
    roll_no: "001",
    program: "B.Tech",
    semester: 3,
    batch_name: "B.Tech 2024-28",
    third_semester_year: 2025,
  };
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () =>
      url.includes("academic/options")
        ? {
            programmes: [
              { program: "B.Tech", semesters: [1, 2, 3, 4, 5, 6, 7, 8] },
            ],
          }
        : { students: [student] },
  }));
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  let downloaded;
  URL.createObjectURL = jest.fn((blob) => {
    downloaded = blob;
    return "blob:student-export";
  });
  URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    render(
      <AlertContext.Provider value={{ showAlert: jest.fn() }}>
        <AdminStudents />
      </AlertContext.Provider>,
    );
    await screen.findByText("Student One");
    fireEvent.click(screen.getByRole("button", { name: "Export students" }));
    const csv = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsText(downloaded);
    });
    expect(csv).not.toContain("third_semester_year");
    expect(csv).not.toContain("2025");
    expect(csv.replace(/^\uFEFF/, "").split("\r\n")[0]).toBe(
      '"name","email","department","institution","roll_no","program","semester","batch_name"',
    );
    expect(csv).toContain('"001","B.Tech","3","B.Tech 2024-28"');
  } finally {
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
  }
});
