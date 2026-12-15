-- Consolidate the catalogue without changing existing programme durations.
ALTER TABLE academic_programmes ADD COLUMN semester_count INTEGER;
UPDATE academic_programmes p SET semester_count = COALESCE(
  (SELECT MAX(semester) FROM academic_programme_semesters s WHERE s.program = p.program), 1);
ALTER TABLE academic_programmes ALTER COLUMN semester_count SET NOT NULL;
ALTER TABLE academic_programmes ADD CONSTRAINT programme_semester_count_positive CHECK (semester_count > 0);
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_academic_option_fk;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_academic_option_fk;
ALTER TABLE students ADD CONSTRAINT students_program_fk FOREIGN KEY (program) REFERENCES academic_programmes(program);
ALTER TABLE subjects ADD CONSTRAINT subjects_program_fk FOREIGN KEY (program) REFERENCES academic_programmes(program);

CREATE FUNCTION validate_programme_semester() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE maximum INTEGER;
BEGIN
  SELECT semester_count INTO maximum FROM academic_programmes WHERE program = NEW.program FOR SHARE;
  IF maximum IS NULL OR NEW.semester NOT BETWEEN 1 AND maximum THEN
    RAISE EXCEPTION 'Semester is outside the programme range' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_validate_student_semester BEFORE INSERT OR UPDATE OF program, semester ON students
FOR EACH ROW EXECUTE FUNCTION validate_programme_semester();
CREATE TRIGGER trg_validate_subject_semester BEFORE INSERT OR UPDATE OF program, semester ON subjects
FOR EACH ROW EXECUTE FUNCTION validate_programme_semester();

CREATE FUNCTION validate_programme_duration() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM students WHERE program = OLD.program AND semester > NEW.semester_count)
    OR EXISTS (SELECT 1 FROM subjects WHERE program = OLD.program AND semester > NEW.semester_count) THEN
    RAISE EXCEPTION 'Programme duration excludes an existing student or subject semester' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_validate_programme_duration BEFORE UPDATE OF semester_count ON academic_programmes
FOR EACH ROW EXECUTE FUNCTION validate_programme_duration();

CREATE OR REPLACE FUNCTION assign_automatic_student_batch() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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

CREATE OR REPLACE FUNCTION standardize_batch_name() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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

-- All live functions now use semester_count; historical migrations remain reproducible.
DROP TABLE academic_programme_semesters;

-- Old students retain their dated history, but it cannot contribute to a new roster.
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
