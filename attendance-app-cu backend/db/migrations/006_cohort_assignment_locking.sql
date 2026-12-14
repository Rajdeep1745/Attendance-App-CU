-- Avoid locking an existing cohort exclusively when correcting a student.
-- Cohort edits and upgrades serialize their own changes separately.
CREATE OR REPLACE FUNCTION assign_automatic_student_batch() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  cycle_year INTEGER;
  course_years INTEGER;
  cohort_start INTEGER;
  cohort_end INTEGER;
BEGIN
  SELECT academic_year INTO cycle_year FROM academic_settings WHERE id;
  SELECT CEIL(MAX(semester) / 2.0)::int INTO course_years
  FROM academic_programme_semesters WHERE program = NEW.program;
  IF course_years IS NULL THEN
    RAISE EXCEPTION 'Programme has no configured semesters' USING ERRCODE = '23514';
  END IF;
  NEW.third_semester_year = COALESCE(NEW.third_semester_year, cycle_year - ((NEW.semester - 1) / 2) + 1);
  cohort_start = NEW.third_semester_year - 1;
  cohort_end = cohort_start + course_years;
  INSERT INTO academic_batches(program, start_year, end_year, name)
  VALUES (NEW.program, cohort_start, cohort_end, NEW.program || ' ' || cohort_start || '-' || RIGHT(cohort_end::text, 2))
  ON CONFLICT (program, start_year) DO NOTHING;
  SELECT id INTO NEW.batch_id FROM academic_batches
  WHERE program = NEW.program AND start_year = cohort_start;
  RETURN NEW;
END;
$$;
