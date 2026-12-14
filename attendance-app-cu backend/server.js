require("dotenv").config();

const express = require("express");
const cors = require("cors");
const db = require("./config/db");
const runMigrations = require("./scripts/migrations");

const subjectRoutes = require("./routes/subjectRoutes");
const studentRoutes = require("./routes/studentRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/usersRoutes");
const faceRoutes = require("./routes/faceRoutes");
const adminRoutes = require("./routes/adminRoutes");
const academicRoutes = require("./routes/academicRoutes");
const apkRoutes = require("./routes/apkRoutes");

const app = express();
app.disable("x-powered-by");
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.use(cors());
app.use(express.json({ limit: "5mb" }));

app.use("/api/subject", subjectRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/face", faceRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/academic", academicRoutes);
app.use("/api/app/apk", apkRoutes);

app.use("/api/health", (req, res) => {
  res.status(200).json({ status: "API is running" });
});

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

app.use((err, req, res, next) => {
  console.error(err);

  if (res.headersSent) {
    return next(err);
  }

  const statusCode =
    err.code === "23505"
      ? 409
      : ["22P02", "22007", "22008", "23514", "23503"].includes(err.code)
        ? 400
        : err.statusCode || err.status || 500;
  const message =
    statusCode === 413
      ? "Request is too large; the maximum JSON payload is 5 MB"
      : statusCode === 409
        ? "A record with these details already exists"
        : err.code && statusCode === 400
          ? "Invalid data or academic configuration"
          : statusCode >= 500
            ? "The request could not be completed"
            : err.message;
  res.status(statusCode).json({ error: message });
});

const PORT = Number(process.env.PORT || 5000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535)
  throw new Error("PORT must be between 1 and 65535");
const HOST =
  process.env.HOST ||
  (process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0");

async function startServer() {
  const client = await db.pool.connect();
  try {
    await runMigrations(client);
    await require("./config/studentDefaults").syncStudentDefaults(client);
    console.log("Database migrations are up to date.");
  } finally {
    client.release();
  }

  // Do not accept requests against an old or partially migrated schema.
  const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on ${HOST}:${PORT}`);
  });
  server.on("error", async (error) => {
    console.error("Server failed to listen:", error.message);
    await db.pool.end();
    process.exitCode = 1;
  });
}

startServer().catch(async (error) => {
  console.error(
    "Startup failed before accepting requests:",
    error.message || error.code || "Database unavailable",
  );
  await db.pool.end();
  process.exitCode = 1;
});
