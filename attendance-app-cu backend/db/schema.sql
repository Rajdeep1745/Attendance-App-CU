-- Current schema snapshot through migration 013.
-- Run this file once against an empty database. No migration files are required.
-- Keep table definitions, functions, triggers and migration records current together.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =====================================================
-- USERS AND TEACHERS
-- =====================================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL,

    email TEXT NOT NULL UNIQUE,

    password TEXT,

    department TEXT,

    institution TEXT NOT NULL CHECK (LENGTH(BTRIM(institution)) > 0),

    role TEXT NOT NULL DEFAULT 'student'
        CHECK (role IN ('teacher', 'student')),

    avatar TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE teachers (
    teacher_id UUID PRIMARY KEY
        REFERENCES users(id)
        ON DELETE CASCADE,

    default_mode TEXT NOT NULL DEFAULT 'manual',

    default_threshold INTEGER NOT NULL
        DEFAULT 75
        CHECK (default_threshold BETWEEN 0 AND 100),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =====================================================
-- ACADEMIC PROGRAMMES AND CYCLE
-- =====================================================

CREATE TABLE academic_programmes (
    program TEXT PRIMARY KEY,
    semester_count INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT programme_semester_count_positive CHECK (semester_count > 0)
);

CREATE TABLE academic_settings (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    parity TEXT CHECK (parity IN ('even', 'odd')),
    revision INTEGER NOT NULL DEFAULT 0,
    academic_year INTEGER NOT NULL DEFAULT (
        EXTRACT(YEAR FROM CURRENT_DATE)::int
        - CASE WHEN EXTRACT(MONTH FROM CURRENT_DATE) < 7 THEN 1 ELSE 0 END
    ) CHECK (academic_year BETWEEN 1900 AND 2200)
);

INSERT INTO academic_settings(id) VALUES (TRUE);

CREATE TABLE academic_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    program TEXT NOT NULL,
    start_year INTEGER CHECK (start_year BETWEEN 1900 AND 2200),
    end_year INTEGER CHECK (end_year > start_year),
    UNIQUE (program, name),
    UNIQUE (id, program),
    CONSTRAINT academic_batches_program_start_key UNIQUE (program, start_year)
);

-- =====================================================
-- SUBJECTS AND TEACHING TEAMS
-- =====================================================

CREATE TABLE subjects (
    subject_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    program TEXT NOT NULL CONSTRAINT subjects_program_fk REFERENCES academic_programmes(program),
    semester INTEGER NOT NULL,

    teacher_id UUID
        REFERENCES teachers(teacher_id)
        ON DELETE SET NULL,

    threshold INTEGER NOT NULL
        DEFAULT 75
        CHECK (threshold BETWEEN 0 AND 100),

    total_students INTEGER NOT NULL
        DEFAULT 0
        CHECK (total_students >= 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE subject_teaching_assistants (
    subject_id TEXT NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
    teacher_id UUID NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
    PRIMARY KEY (subject_id, teacher_id)
);

-- =====================================================
-- STUDENTS AND CURRENT ENROLLMENTS
-- =====================================================

CREATE TABLE students (
    student_id UUID PRIMARY KEY
        REFERENCES users(id)
        ON DELETE CASCADE,

    roll_no TEXT NOT NULL DEFAULT '-',

    program TEXT NOT NULL CONSTRAINT students_program_fk REFERENCES academic_programmes(program),

    semester INTEGER NOT NULL
        CHECK (semester > 0),

    face_registered BOOLEAN NOT NULL DEFAULT FALSE,

    attendance_percentage NUMERIC(5,2)
        NOT NULL
        DEFAULT 0
        CHECK (attendance_percentage BETWEEN 0 AND 100),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    batch_id UUID REFERENCES academic_batches(id),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'passed')),
    last_upgrade_revision INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT students_batch_program_fk FOREIGN KEY (batch_id, program)
        REFERENCES academic_batches(id, program) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    student_id UUID NOT NULL
        REFERENCES students(student_id)
        ON DELETE CASCADE,

    subject_id TEXT NOT NULL
        REFERENCES subjects(subject_id)
        ON DELETE CASCADE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(student_id, subject_id)
);

-- =====================================================
-- ATTENDANCE AND ARCHIVED SEMESTER TOTALS
-- =====================================================

CREATE TABLE subject_attendances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    subject_id TEXT NOT NULL
        REFERENCES subjects(subject_id)
        ON DELETE CASCADE,

    date DATE NOT NULL,

    attendance_percentage NUMERIC(5,2)
        NOT NULL
        DEFAULT 0
        CHECK (attendance_percentage BETWEEN 0 AND 100),

    presences INTEGER NOT NULL
        DEFAULT 0
        CHECK (presences >= 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(subject_id, date)
);

CREATE TABLE student_attendances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    student_id UUID NOT NULL
        REFERENCES students(student_id)
        ON DELETE CASCADE,

    subject_id TEXT NOT NULL
        REFERENCES subjects(subject_id)
        ON DELETE CASCADE,

    date DATE NOT NULL,

    present BOOLEAN NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    program TEXT NOT NULL,
    semester INTEGER NOT NULL,

    UNIQUE(student_id, subject_id, date)
);

CREATE TABLE attendance_archives (
  student_id UUID NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  program TEXT NOT NULL,
  semester INTEGER NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  total_classes INTEGER NOT NULL CHECK (total_classes >= 0),
  attended_classes INTEGER NOT NULL CHECK (attended_classes BETWEEN 0 AND total_classes),
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(student_id, program, semester, subject_id)
);

-- =====================================================
-- FACE TEMPLATES
-- =====================================================

CREATE TABLE student_face_data (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    student_id UUID NOT NULL
        REFERENCES students(student_id)
        ON DELETE CASCADE,

    sample_index INTEGER NOT NULL
        CHECK (sample_index BETWEEN 1 AND 2),

    image_url TEXT,

    embedding JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(student_id, sample_index)
);

-- =====================================================
-- INDEXES
-- =====================================================

CREATE INDEX idx_enrollments_subject_id
ON enrollments(subject_id);


CREATE INDEX idx_enrollments_student_id
ON enrollments(student_id);


CREATE INDEX idx_student_attendances_subject_date
ON student_attendances(subject_id, date);


CREATE INDEX idx_student_attendances_student_subject
ON student_attendances(student_id, subject_id);


CREATE INDEX idx_subject_attendances_subject_date
ON subject_attendances(subject_id, date);


CREATE INDEX idx_student_face_data_student_id
ON student_face_data(student_id);


CREATE INDEX idx_students_program_semester
ON students(program, semester);


CREATE INDEX idx_subjects_teacher_id
ON subjects(teacher_id);

CREATE INDEX idx_students_batch ON students(batch_id);
CREATE INDEX idx_subject_teaching_assistants_teacher ON subject_teaching_assistants(teacher_id);
CREATE INDEX student_attendance_semester_idx ON student_attendances(student_id, program, semester);

-- =====================================================
-- ACADEMIC VALIDATION AND AUTOMATIC BATCH ASSIGNMENT
-- =====================================================

CREATE FUNCTION validate_programme_semester() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  maximum INTEGER;
BEGIN
  SELECT semester_count INTO maximum
  FROM academic_programmes
  WHERE program = NEW.program
  FOR SHARE;
  IF maximum IS NULL OR NEW.semester NOT BETWEEN 1 AND maximum THEN
    RAISE EXCEPTION 'Semester is outside the programme range' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION validate_programme_duration() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM students WHERE program = OLD.program AND semester > NEW.semester_count)
    OR EXISTS (SELECT 1 FROM subjects WHERE program = OLD.program AND semester > NEW.semester_count) THEN
    RAISE EXCEPTION 'Programme duration excludes an existing student or subject semester' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION assign_automatic_student_batch() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  cycle_year INTEGER;
  course_years INTEGER;
  cohort_start INTEGER;
  cohort_end INTEGER;
BEGIN
  SELECT CEIL(semester_count / 2.0)::int INTO course_years
  FROM academic_programmes WHERE program = NEW.program;
  IF course_years IS NULL THEN
    RAISE EXCEPTION 'Programme has no configured semesters' USING ERRCODE = '23514';
  END IF;
  -- Keep the known admission year during programme changes and semester upgrades.
  IF NEW.batch_id IS NOT NULL THEN
    SELECT start_year INTO cohort_start FROM academic_batches WHERE id = NEW.batch_id;
    IF cohort_start IS NULL THEN
      RAISE EXCEPTION 'Batch not found or missing starting year' USING ERRCODE = '23503';
    END IF;
  ELSE
    SELECT academic_year INTO cycle_year FROM academic_settings WHERE id;
    cohort_start = cycle_year - ((NEW.semester - 1) / 2);
  END IF;
  cohort_end = cohort_start + course_years;
  INSERT INTO academic_batches(program, start_year, end_year, name)
  VALUES (NEW.program, cohort_start, cohort_end, NEW.program || ' ' || cohort_start || '-' || RIGHT(cohort_end::text, 2))
  ON CONFLICT (program, start_year) DO NOTHING;
  SELECT id INTO NEW.batch_id FROM academic_batches
  WHERE program = NEW.program AND start_year = cohort_start;

  RETURN NEW;
END;
$$;

CREATE FUNCTION standardize_batch_name() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  course_years INTEGER;
BEGIN
  IF NEW.start_year IS NOT NULL THEN
    SELECT CEIL(semester_count / 2.0)::int INTO course_years
    FROM academic_programmes WHERE program = NEW.program;
    IF course_years IS NULL THEN
      RAISE EXCEPTION 'Programme has no configured semesters' USING ERRCODE = '23514';
    END IF;
    NEW.end_year = NEW.start_year + course_years;
    IF NEW.end_year > 2200 THEN
      RAISE EXCEPTION 'Batch ending year must not exceed 2200' USING ERRCODE = '23514';
    END IF;
    NEW.name = NEW.program || ' ' || NEW.start_year || '-' || RIGHT(NEW.end_year::text, 2);
  END IF;

  RETURN NEW;
END;
$$;

-- =====================================================
-- ENROLLMENT SYNCHRONIZATION
-- =====================================================

CREATE FUNCTION sync_current_student_enrollments()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM enrollments e USING subjects su
  WHERE e.subject_id = su.subject_id AND e.student_id = NEW.student_id
    AND (NEW.status = 'passed' OR su.program <> NEW.program OR su.semester <> NEW.semester);
  INSERT INTO enrollments(student_id, subject_id)
  SELECT NEW.student_id, su.subject_id FROM subjects su
  WHERE NEW.status = 'active' AND su.program = NEW.program AND su.semester = NEW.semester
  ON CONFLICT DO NOTHING;
  UPDATE subjects su
  SET total_students = (
    SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = su.subject_id
  );

  RETURN NEW;
END;
$$;

CREATE FUNCTION sync_current_subject_enrollments()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM enrollments e USING students st
  WHERE e.student_id = st.student_id AND e.subject_id = NEW.subject_id
    AND (st.status = 'passed' OR st.program <> NEW.program OR st.semester <> NEW.semester);
  INSERT INTO enrollments(student_id, subject_id)
  SELECT st.student_id, NEW.subject_id FROM students st
  WHERE st.status = 'active' AND st.program = NEW.program AND st.semester = NEW.semester
  ON CONFLICT DO NOTHING;
  UPDATE subjects
  SET total_students = (
    SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = NEW.subject_id
  )
  WHERE subject_id = NEW.subject_id;

  RETURN NEW;
END;
$$;

CREATE FUNCTION validate_current_enrollment() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  student students%ROWTYPE;
BEGIN
  SELECT * INTO student FROM students WHERE student_id = NEW.student_id FOR UPDATE;
  IF student.status <> 'active' OR NOT EXISTS
    (SELECT 1 FROM subjects WHERE subject_id = NEW.subject_id
      AND program = student.program AND semester = student.semester) THEN
    RAISE EXCEPTION 'Student is not active in this subject semester' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- =====================================================
-- ATTENDANCE SNAPSHOTS AND CURRENT SEMESTER PERCENTAGES
-- =====================================================

CREATE FUNCTION capture_attendance_semester() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  SELECT program, semester INTO NEW.program, NEW.semester
  FROM subjects
  WHERE subject_id = NEW.subject_id;

  RETURN NEW;
END;
$$;

CREATE FUNCTION reset_current_semester_attendance() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.program IS DISTINCT FROM NEW.program
    OR OLD.semester IS DISTINCT FROM NEW.semester
    OR OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.attendance_percentage = 0;
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION refresh_current_semester_attendance() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  previous_student UUID;
  current_student UUID;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    previous_student = OLD.student_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    current_student = NEW.student_id;
  END IF;

  UPDATE students st SET attendance_percentage = CASE WHEN st.status = 'active' THEN (
    SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
    FROM student_attendances a
    WHERE a.student_id = st.student_id AND a.program = st.program AND a.semester = st.semester
  ) ELSE 0 END
  WHERE st.student_id IN (previous_student, current_student);

  RETURN NULL;
END;
$$;

-- =====================================================
-- TEACHER ACCESS AND REPORT HELPERS
-- =====================================================

CREATE FUNCTION can_teach(subject_key TEXT, teacher_key UUID) RETURNS BOOLEAN
LANGUAGE SQL STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM subjects s CROSS JOIN academic_settings a
    WHERE s.subject_id = subject_key AND (s.teacher_id = teacher_key OR EXISTS (
      SELECT 1 FROM subject_teaching_assistants ta WHERE ta.subject_id = s.subject_id AND ta.teacher_id = teacher_key))
    AND (a.parity IS NULL OR s.semester % 2 = CASE a.parity WHEN 'even' THEN 0 ELSE 1 END));
$$;

CREATE FUNCTION frequent_absentees(
    subject_id_input TEXT
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    absences BIGINT
)
LANGUAGE SQL
AS $$
    SELECT
        s.student_id AS id,
        u.name,
        COUNT(*) AS absences

    FROM student_attendances sa

    INNER JOIN students s
        ON s.student_id = sa.student_id

    INNER JOIN users u
        ON u.id = s.student_id

    WHERE sa.subject_id = subject_id_input
      AND sa.present = FALSE

    GROUP BY
        s.student_id,
        u.name

    ORDER BY
        absences DESC,
        u.name ASC;
$$;

CREATE FUNCTION update_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();


  RETURN NEW;
END;
$$;

-- =====================================================
-- TRIGGERS
-- =====================================================

CREATE TRIGGER trg_validate_student_semester
BEFORE INSERT OR UPDATE OF program, semester ON students
FOR EACH ROW EXECUTE FUNCTION validate_programme_semester();

CREATE TRIGGER trg_validate_subject_semester
BEFORE INSERT OR UPDATE OF program, semester ON subjects
FOR EACH ROW EXECUTE FUNCTION validate_programme_semester();

CREATE TRIGGER trg_validate_programme_duration
BEFORE UPDATE OF semester_count ON academic_programmes
FOR EACH ROW EXECUTE FUNCTION validate_programme_duration();

CREATE TRIGGER trg_assign_automatic_student_batch
BEFORE INSERT OR UPDATE OF program, batch_id ON students
FOR EACH ROW EXECUTE FUNCTION assign_automatic_student_batch();

CREATE TRIGGER standardize_batch_name
BEFORE INSERT OR UPDATE OF program, start_year, end_year, name ON academic_batches
FOR EACH ROW EXECUTE FUNCTION standardize_batch_name();

CREATE TRIGGER trg_sync_student_enrollments
AFTER INSERT OR UPDATE OF program, semester, status ON students
FOR EACH ROW EXECUTE FUNCTION sync_current_student_enrollments();

CREATE TRIGGER trg_sync_subject_enrollments
AFTER INSERT OR UPDATE OF program, semester ON subjects
FOR EACH ROW EXECUTE FUNCTION sync_current_subject_enrollments();

CREATE TRIGGER trg_validate_current_enrollment
BEFORE INSERT OR UPDATE ON enrollments
FOR EACH ROW EXECUTE FUNCTION validate_current_enrollment();

CREATE TRIGGER capture_attendance_semester
BEFORE INSERT OR UPDATE OF subject_id, student_id ON student_attendances
FOR EACH ROW EXECUTE FUNCTION capture_attendance_semester();

CREATE TRIGGER trg_reset_current_semester_attendance
BEFORE UPDATE OF program, semester, status ON students
FOR EACH ROW EXECUTE FUNCTION reset_current_semester_attendance();

CREATE TRIGGER trg_refresh_current_semester_attendance
AFTER INSERT OR UPDATE OR DELETE ON student_attendances
FOR EACH ROW EXECUTE FUNCTION refresh_current_semester_attendance();

CREATE TRIGGER trg_student_face_updated_at
BEFORE UPDATE ON student_face_data
FOR EACH ROW EXECUTE FUNCTION update_timestamp();

-- =====================================================
-- CURRENT ROSTER SUBJECT REPORTS
-- =====================================================

CREATE VIEW current_subject_attendances AS
SELECT a.subject_id, a.date,
  ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / COUNT(*)) AS attendance_percentage,
  COUNT(*) FILTER (WHERE a.present) AS presences
FROM student_attendances a
JOIN enrollments e ON e.student_id = a.student_id AND e.subject_id = a.subject_id
JOIN students st ON st.student_id = a.student_id
JOIN subjects su ON su.subject_id = a.subject_id
WHERE st.status = 'active' AND a.program = st.program AND a.semester = st.semester
  AND su.program = a.program AND su.semester = a.semester
GROUP BY a.subject_id, a.date;

-- =====================================================
-- SNAPSHOT MIGRATION BASELINE
-- =====================================================

-- These changes are already included above. The startup migration runner skips
-- them and can still apply future migrations to this installation.
CREATE TABLE schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations(name) VALUES
    ('001_account_security_and_academic_constraints.sql'),
    ('002_optional_password_changes.sql'),
    ('003_remove_token_versions.sql'),
    ('004_academic_progression.sql'),
    ('005_automatic_batches_and_teaching_teams.sql'),
    ('006_cohort_assignment_locking.sql'),
    ('007_attendance_semester_snapshots.sql'),
    ('008_standard_batch_names.sql'),
    ('009_derived_batch_end_year.sql'),
    ('010_remove_third_semester_year.sql'),
    ('011_programme_semester_counts.sql'),
    ('012_current_semester_attendance.sql'),
    ('013_remove_legacy_account_and_assistant_fields.sql');

COMMIT;
