import {
  parseCsv,
  spreadsheetColumns,
  batchColumns,
} from "../../utils/studentSpreadsheet";

test("shared student CSV accepts Excel BOM, quoted commas, multiline values", () => {
  const rows = parseCsv(
    '\uFEFFname,email,department,institution,roll_no,program,semester,batch_name\r\n"Student, One",student@example.test,CSE,"College\nCampus",001,B.Tech,3,B.Tech 2024-28',
  );
  expect(rows).toEqual([
    {
      name: "Student, One",
      email: "student@example.test",
      department: "CSE",
      institution: "College\nCampus",
      roll_no: "001",
      program: "B.Tech",
      semester: "3",
      batch_name: "B.Tech 2024-28",
    },
  ]);
});

test("shared CSV parser rejects malformed quotes and missing template columns", () => {
  expect(() => parseCsv('name,email\n"unclosed')).toThrow(
    "unclosed quoted field",
  );
  expect(() => parseCsv("name,email\nStudent,student@example.test")).toThrow(
    "Missing required template columns",
  );
});

test("student imports require batch data while batch creation keeps the identity-only template", () => {
  expect(() =>
    parseCsv(
      "name,email,roll_no,program,semester\nStudent,student@example.test,1,CSE,2",
    ),
  ).toThrow("batch_name");
});

test("student spreadsheet schema excludes the retired year field and ignores it in older files", () => {
  expect(spreadsheetColumns).toEqual([
    "name",
    "email",
    "department",
    "institution",
    "roll_no",
    "program",
    "semester",
    "batch_name",
  ]);
  const rows = parseCsv(
    "name,email,department,institution,roll_no,program,semester,batch_name,third_semester_year\nStudent,one@example.test,CSE,College,001,B.Tech,3,B.Tech 2024-28,invalid",
  );
  expect(rows[0]).not.toHaveProperty("third_semester_year");
  expect(rows[0].semester).toBe("3");
});

test("batch template needs only identity fields and ignores academic/profile columns", () => {
  expect(batchColumns).toEqual(["name", "email", "roll_no"]);
  expect(
    parseCsv(
      "name,email,roll_no,program,semester\nStudent,one@example.test,001,B.Tech,8",
      { columns: batchColumns, requiredColumns: batchColumns },
    ),
  ).toEqual([{ name: "Student", email: "one@example.test", roll_no: "001" }]);
});
