-- The batch itself is the persisted cohort anchor; no temporary semester-year field.
DROP TRIGGER trg_assign_automatic_student_batch ON students;
CREATE OR REPLACE FUNCTION assign_automatic_student_batch() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  cycle_year INTEGER;
  course_years INTEGER;
  cohort_start INTEGER;
  cohort_end INTEGER;
BEGIN
  SELECT CEIL(MAX(semester) / 2.0)::int INTO course_years
  FROM academic_programme_semesters WHERE program = NEW.program;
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
ALTER TABLE students DROP COLUMN third_semester_year;
CREATE TRIGGER trg_assign_automatic_student_batch
BEFORE INSERT OR UPDATE OF program, batch_id ON students
FOR EACH ROW EXECUTE FUNCTION assign_automatic_student_batch();
