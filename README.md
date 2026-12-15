# Attendify — website and shared backend

React website, Express API, PostgreSQL schema and retained Python recognition service. The [Flutter client](../attendify_mobile/README.md) shares this API/database. Read [handover.md](handover.md) for architecture and deferred work.

## Current rules

- Public signup is closed on the API and both clients. Only administrators create accounts.
- Attendance is manual, with one record per subject per day. Recognition UI is hidden; recognition code/issues are retained and deferred.
- Programmes, semesters, subject metadata and enrollments come from PostgreSQL, without a bundled application catalogue.
- Matching programme/semester updates re-enroll students, including previous admin removals.
- Teachers view rosters and take attendance; administrators manage accounts, subjects, assignments and enrollment.
- Students and teachers can upload JPEG, PNG or WebP profile photos and edit their required Institution field. Profile changes use authenticated API routes.
- Web write actions ignore repeat clicks while their request is pending. The Flutter app uses the same protection for active writes and navigation taps.
- The mobile teacher dashboard shows total students, classes held, today's present count and today's absent count. Manual attendance saves reload the day and refresh the dashboard; the shared Attendify loading view stays visible for at least one second.
- The mobile Profile info menu shows developer details and offers one bug report or feature request email addressed to both developers.

## Setup

Install compatible Node/npm, PostgreSQL and the locked packages:

```powershell
npm ci
npm --prefix "./attendance-app-cu backend" ci
```

The tracked [.env.example](.env.example) and [backend example](<attendance-app-cu backend/.env.example>) contain safe templates. Existing local secrets were preserved. For a new checkout, copy each example to `.env` and fill the backend credentials.

Root `.env` uses the origin with a trailing slash, without `/api`:

```dotenv
PORT=3000
REACT_APP_BACKEND_URL=/
```

Backend `.env`:

```dotenv
NODE_ENV=development
DB_HOST=localhost
DB_PORT=5432
DB_NAME=attendance_app
DB_USER=attendance_app
DB_PASSWORD=replace-locally
JWT_SECRET=replace-with-a-long-random-secret
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-locally
DEFAULT_ACCOUNT_PASSWORD=12345678
PORT=5000
```

Keep secrets out of React variables. The website calls `/api` on its own origin: the CRA development proxy forwards it to port 5000; a production reverse proxy must forward `/api` to port 5000. Restart `npm start` after changing proxy configuration. The API no longer restricts browser origins; JWT authentication, HTTPS and network access controls remain necessary. Auth attempts are throttled in memory; use a shared store for multiple API processes.

For a **new empty database**, create the database/login and run:

```powershell
npm --prefix "./attendance-app-cu backend" run db:init
```

`db:init` executes only the complete current `db/schema.sql` snapshot, atomically; it does not execute migration files. You can also run `schema.sql` directly in a PostgreSQL client. Both methods include the required settings row and record migrations 001�016 as already represented, so backend startup skips them. No accounts, programmes or subjects are seeded.

Setup is for an empty database and is not repeatable against existing tables. Configure each programme and its positive `semester_count` in `academic_programmes`; semesters 1 through that count are valid.

For an **existing database**, pending versioned migrations run automatically whenever the backend starts, before it accepts requests. Already-applied migrations are skipped. If migration fails, startup stops; it does not serve against a partially updated schema. The optional manual command is:

```powershell
npm --prefix "./attendance-app-cu backend" run db:migrate
```

The current snapshot includes programme foreign keys and semester-range validation triggers. Existing database migrations preserve data and roll back on failure; the migration role must own the objects it alters or receive the required privileges from their owner.

## Run

```powershell
npm run both
```

This starts React at port 3000 and API at port 5000. Other devices can open the VM's LAN address or a private DNS name on port 3000 for testing. A network administrator can create a campus-only DNS record; a hosts-file entry on each device is a small-scale alternative. `/landing` offers login and `/admin/login` is the admin console. Separate processes: `npm start` and `npm run backend`. For regular campus access, serve the production build behind an HTTPS reverse proxy and forward `/api` to the backend.

The landing page has a Download APK button beside Login. The signed-in navbar also has an Android download icon beside the profile photo. Its panel stays visible on phones as a bottom sheet. The backend serves the highest-build APK named `Attendify-<version>+<build>.apk` from `public/apk/`; the legacy `Attendify.apk` is used when no versioned APK exists. The Flutter release script can copy a verified versioned APK here with `-CopyToWebsite`; it does not replace the legacy file. The backend checks the folder for each download, so a new APK does not require a website rebuild. If the backend runs separately from this repository, set `APK_DIRECTORY` to the deployed APK folder. Android updates require the same application ID and signing key, and devices may still warn about an APK installed outside an app store.

Python is **not required for the active manual workflow**. Its launch commands remain `npm run face-service` (Windows) and `npm run with-face-service` (all three processes). Existing recognition upload/model contracts remain documented in the handover and have not been repaired or recalibrated.

## Administrator workflow

1. Configure academic options in the database.
2. Log in as admin and configure the academic year, even/odd cycle and first attendance start month. Create each batch and its first students in **Batches**. Further students can be added/imported into an existing batch through **Students**; teachers use their existing forms/CSV templates in [public/data](public/data).
3. New accounts use the shared initial password `12345678`. Creation downloads `new-account-credentials.csv` with the initial credentials. Save/share it securely; existing-account updates preserve passwords and do not return credentials.
4. Users can sign in immediately with the administrator-provided password. Password changes are optional and keep users signed in; existing JWTs remain valid until normal expiry.
5. Create database subjects and assign teachers; matching students enroll automatically.
6. Teachers select a subject/date, mark every enrolled student and save. Existing dates are editable; manual records/summary updates commit together.

Students can view their attendance, reports and roster; peer contact/profile fields are restricted. Account/profile APIs remain JWT-protected. Daily attendance, subject percentages and overall percentages have separate meanings.

## Checks

```powershell
npm run build
npm test -- --watchAll=false --passWithNoTests
```

Frontend tests live in `src/tests/`, backend integration tests in `attendance-app-cu backend/tests/`, and the face-service manual check in `face_service/tests/`. Flutter tests remain in `attendify_mobile/test/`. `/health` reports API process health, not DB readiness.

No complete deployment pipeline/license file is present. Retained face-service implementation details and deferred risks are in the handover; Android identity/signing is documented in the mobile README.

## Batches and semester progression

Restart the backend before using updated clients. Versioned migrations run on startup. Migration `005_automatic_batches_and_teaching_teams.sql` infers existing students' cohort years once, assigns programme-specific batches and preserves old teaching assistant assignments. Migration `006_cohort_assignment_locking.sql` keeps cohort corrections compatible with concurrent upgrades.

Batches use their programme and starting year as the permanent cohort identity. Create a batch with its first students in **Batches**. Student creation no longer creates cohorts implicitly. Further student imports must name an existing batch for the same programme and an active semester in that batch. Semester upgrades preserve batch membership.

- **Batches** provides programme/search filters, cohort summaries and a **View batch** dialog showing its students. **Add batch** imports its own CSV template (`name,email,roll_no`), a programme selected from **Programmes**, and a start year picked from the year calendar. The end year is calculated from the programme duration (two semesters per year, rounding up). A live preview shows the standard name, such as **B.Tech 2024-28**. Save Excel spreadsheets as CSV before uploading. The selected academic starting year and parity determine the semester: `(academicYear - startYear) * 2 + (even ? 2 : 1)`. Configure the cycle before creating a batch. Batches outside the configured semester range are rejected. All rows succeed together or none are saved. Existing cohorts with matching years are reused. New account credentials are downloaded.
- **Edit batch** corrects the starting year for the entire cohort; the end year and name are calculated automatically. Corrections preserve attendance and each student's upgrade marker.
- Student templates and exports contain name, email, department, institution, roll number, programme, semester and `batch_name`. Use the exact name shown in Batches. The batch must already exist; missing/unknown batches and semester mismatches are reported per row. Extra retired columns remain ignored, but older CSVs must add `batch_name`.
- Use **Change cycle** in Dashboard or Batches to select the academic year and incoming even/odd semesters. Teacher subjects follow this setting. **Upgrade students** or the per-batch upgrade action opens a review dialog before proceeding. The start month and year (for example, January 2027) can be set when selecting a new cycle or edited independently at any time using **Set start month** / **Edit start month**, without upgrading students. After a successful upgrade, **Change academic cycle** still reopens to confirm or enter the month. Attendance remains paused until any required upgrade is complete and a start month is saved. Failed/no-op upgrades do not open the month prompt.
- Upgrades atomically archive subject totals by semester, retain dated attendance for active students, reset current attendance and synchronize enrollment. Only when final-semester students become **Passed** are their dated records deleted, after preserving all semester totals for both clients. Migration `007_attendance_semester_snapshots.sql` stores each dated record's programme and semester so retained history does not inflate current attendance. Each student advances once per cycle even if their cohort is corrected afterward. Archive conflicts roll back the operation.

Migration `014_academic_term_boundaries.sql` retains separate term boundaries and tags students and new attendance with their cycle revision. Every subject in a cycle shares its start month. Current rosters, totals, daily views and reports require matching term membership and dates on/after the first day of that month. Earlier raw records stay stored until graduation; changing a boundary recomputes current totals. Existing installations must save their first boundary after restarting the backend. The migration preserves earlier dated semesters without guessing their term. Graduation summaries respect the saved historical boundaries.

Migration `016_guard_pending_term_attendance.sql` prevents attendance writes while an upgrade is pending, even when the incoming start month has already been saved.

Admins may correct the current cycle's start month earlier or later, including a month on or before an earlier cycle's boundary. The change preserves the cycle revision, students' semesters, historical term boundaries and raw attendance. Current totals are recomputed using the updated month and matching cycle membership.

Migration `015_repair_academic_term_setup.sql` repairs installations that already recorded an earlier 014 without `requires_upgrade` or the scoped enrollment view. It adds the missing setup without replaying attendance adoption or resetting stored marks.

Manual attendance is saved locally after every edit on web and mobile, scoped to the API, teacher, subject, cycle and original class date. Reloading/reopening restores pending marks and the saved roster, including during API outages. Dates before the semester start month are disabled; submission checks fresh rules before sending and includes the cycle revision. Only a successful server acknowledgement clears the submitted draft. Old-cycle drafts are kept separate, and storage failures are shown explicitly. Reconnect and submit again to retry; drafts are not submitted automatically.

Programme duration comes from `academic_programmes.semester_count`; every semester from 1 through that count is valid. On a subject, **Assign Teacher / Change Teacher** opens one teaching-team dialog containing the primary teacher and an add-assistant dropdown. Multiple teaching assistants can be selected, removed and saved atomically. The primary teacher cannot also be an assistant. Every assistant receives the same subject permissions as the primary teacher; removing them revokes that access.

### Regression checks

```powershell
$env:CI='true'
npm test -- --watchAll=false --runInBand
npm run build
# Use a disposable local PostgreSQL instance on a port other than 5432.
$env:TEST_DATABASE_URL='postgres://postgres@127.0.0.1:55441/postgres'
npm --prefix './attendance-app-cu backend' test
```

The integration suite creates and removes a uniquely named database on that explicit instance. It requires permission to create databases and temporary roles, and never uses the configured application database. Without `TEST_DATABASE_URL`, the integration suite is skipped.

### Programme management

**Programmes** in the admin sidebar lists the configured programmes and semester counts, with add and edit dialogs. Names and consecutive semester counts are shared by the website and mobile APIs. A rename updates linked students, subjects, batches, dated attendance and archived totals atomically. Reducing the semester count is blocked when students or subjects still use those semesters. Batch end years and names are recalculated when programme duration changes.

Migration `008_standard_batch_names.sql` standardizes existing batch names and enforces the same naming convention for future writes. Batch uploads require a selected programme; programme and semester columns are not needed in the batch template.

Migration `009_derived_batch_end_year.sql` applies programme duration to existing and future batch ending years. Eight semesters starting in 2026 produce **B.Tech 2026-30**. Both batch creation and editing ignore client-supplied ending years and calculate them from the configured semesters.

Migration `010_remove_third_semester_year.sql` removes the temporary student year column and anchors automatic assignment directly to batch membership, preserving existing cohorts.

### Attendance dates, deletion and shared student details

The website manual attendance date picker already loads, creates and edits a past class date. The mobile manual attendance screen now also allows choosing a past date and loads that day's existing marks before saving. Both use the same backend upsert, preventing duplicate records for the same student, subject and date.

Admin delete dialogs remove only empty batches and unused programmes. A programme linked to students, subjects, batches or archived attendance is blocked. Empty batches remain visible in the list. The batch overview counters are removed, while Dashboard counts active students only.

Set `STUDENT_DEPARTMENT=Computer Science and Engineering` and `STUDENT_INSTITUTION=University of Calcutta` in the backend `.env`. These shared values apply to all students on server startup, imports and profile updates; per-student spreadsheet values do not override them. The student import template uses `name,email,roll_no,program,semester`, and the batch template uses only `name,email,roll_no`. The teacher template contains headers only.

### Recorded class dates and teaching teams

Teacher attendance calendars on web and app highlight dates with recorded attendance, including classes where everyone was absent. Web calendars underline those days and provide an accessible label; mobile calendars show a marker and matching legend. Unmarked dates remain available for entering attendance. Saving a class refreshes the recorded-date list. The graph API returns date-only strings to preserve the correct calendar day across time zones.

Primary teachers and assigned teaching assistants share the same permissions for subject rosters, daily attendance, history graphs, reports, attendance edits and subject thresholds. Access still follows the selected semester cycle and assigned subjects for both roles. Removing an assistant revokes their access.

APK building and publishing are managed by the project owner. Source updates and checks do not update the distributed APK.

Migration `011_programme_semester_counts.sql` converts the legacy semester catalogue to a positive `semester_count` on each programme and removes `academic_programme_semesters`. Existing maximum semesters are preserved; empty catalogues start at one semester. Database triggers reject out-of-range student/subject semesters and duration reductions that exclude existing records. The current `db/schema.sql` snapshot includes these changes directly; the versioned migration remains available for existing databases.

Live subject averages, graphs, class counts and reports use `current_subject_attendances`, calculated from dated attendance belonging to the currently enrolled, active students in the matching programme and semester. Previous cohorts retain their history without contributing to the replacement roster. If students from multiple batches are enrolled in the same programme/semester, subject-level reports cover that combined current roster.

Migration `012_current_semester_attendance.sql` removes the redundant batch `last_revision` field; each student's `last_upgrade_revision` still prevents duplicate upgrades. Student attendance percentages use only dated records matching the current programme and semester. Database triggers reset the percentage to zero whenever programme, semester or status changes, and refresh it when attendance records are inserted, edited or deleted. Earlier semesters retain their dated history without contributing to the current percentage.

Migration `013_remove_legacy_account_and_assistant_fields.sql` removes `subjects.assistant_id` and `users.must_change_password`. Teaching assistants remain in `subject_teaching_assistants`, which is the source used for access checks and teaching-team changes. Historical migrations retain their original definitions for existing installations. Fresh installations use the complete current schema snapshot instead.
