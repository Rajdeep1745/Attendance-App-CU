import { renderWithAlerts as render } from "../testUtils";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import TeachingTeamModal from "../../app/admin/TeachingTeamModal";

const teachers = [
  { id: "teacher-1", name: "Primary Teacher", email: "primary@example.test" },
  { id: "teacher-2", name: "First Assistant", email: "first@example.test" },
  { id: "teacher-3", name: "Second Assistant", email: "second@example.test" },
];
const subject = {
  subject_id: "subject-1",
  name: "Mathematics",
  program: "B.Tech",
  semester: 3,
  teacher_id: "teacher-1",
  teaching_assistants: [],
};

test("the teacher dialog saves multiple assistants together and excludes the primary teacher", async () => {
  const onSaved = jest.fn();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      subject: { ...subject, teaching_assistants: teachers.slice(1) },
    }),
  });
  render(
    <TeachingTeamModal
      subject={subject}
      teachers={teachers}
      onClose={jest.fn()}
      onSaved={onSaved}
    />,
  );
  const dropdown = screen.getByLabelText("Add teaching assistant");
  expect(
    within(dropdown).queryByRole("option", { name: /Primary Teacher/ }),
  ).not.toBeInTheDocument();
  fireEvent.change(dropdown, { target: { value: "teacher-2" } });
  fireEvent.change(dropdown, { target: { value: "teacher-3" } });
  expect(
    screen.getByRole("button", { name: "Remove First Assistant" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Remove Second Assistant" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save teaching team" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
    teacherId: "teacher-1",
    assistantIds: ["teacher-2", "teacher-3"],
  });
});

test("save failures retain the selected assistants and show a red error message", async () => {
  const onSaved = jest.fn();
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ error: "Teaching team could not be saved" }),
  });
  render(
    <TeachingTeamModal
      subject={subject}
      teachers={teachers}
      onClose={jest.fn()}
      onSaved={onSaved}
    />,
  );
  fireEvent.change(screen.getByLabelText("Add teaching assistant"), {
    target: { value: "teacher-2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save teaching team" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Teaching team could not be saved",
  );
  expect(
    screen.getByRole("button", { name: "Remove First Assistant" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveClass("toast-alert", "toast-danger");
  expect(onSaved).not.toHaveBeenCalled();
});
