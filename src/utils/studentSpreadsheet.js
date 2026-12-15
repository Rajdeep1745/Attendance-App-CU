export const spreadsheetColumns = [
  "name",
  "email",
  "department",
  "institution",
  "roll_no",
  "program",
  "semester",
  "batch_name",
];

const csvCell = (value) => {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
};

export const downloadCsv = (filename, rows) => {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

export const batchColumns = ["name", "email", "roll_no"];

export const parseCsv = (
  text,
  {
    columns = spreadsheetColumns,
    requiredColumns = [
      "name",
      "email",
      "roll_no",
      "program",
      "semester",
      "batch_name",
    ],
  } = {},
) => {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell.replace(/\r$/, ""));
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  row.push(cell.replace(/\r$/, ""));
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  if (rows.length < 2)
    throw new Error("The CSV must include a header and at least one student.");

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length) {
    throw new Error(`Missing required template columns: ${missing.join(", ")}`);
  }

  return rows.slice(1).map((values) => {
    const result = {};
    headers.forEach((header, index) => {
      if (columns.includes(header))
        result[header] = (values[index] || "").trim();
    });
    return result;
  });
};
