ALTER TABLE academic_settings ADD COLUMN academic_year INTEGER NOT NULL DEFAULT
  (EXTRACT(YEAR FROM CURRENT_DATE)::int - CASE WHEN EXTRACT(MONTH FROM CURRENT_DATE) < 7 THEN 1 ELSE 0 END)
  CHECK (academic_year BETWEEN 1900 AND 2200);
ALTER TABLE academic_batches ADD COLUMN start_year INTEGER CHECK (start_year BETWEEN 1900 AND 2200);
ALTER TABLE academic_batches ADD COLUMN end_year INTEGER CHECK (end_year > start_year);
ALTER TABLE academic_batches ADD CONSTRAINT academic_batches_program_start_key UNIQUE(program, start_year);
ALTER TABLE students ADD COLUMN third_semester_year INTEGER CHECK (third_semester_year BETWEEN 1901 AND 2200);
ALTER TABLE students ADD COLUMN last_upgrade_revision INTEGER NOT NULL DEFAULT 0;

UPDATE academic_batches b SET
  start_year = SUBSTRING(b.name FROM '(\d{4})')::int,
  end_year = SUBSTRING(b.name FROM '(\d{4})')::int + COALESCE(
    (SELECT CEIL(MAX(semester) / 2.0)::int FROM academic_programme_semesters p WHERE p.program = b.program), 1)
WHERE b.name ~ '\d{4}';
UPDATE academic_batches SET name = program || ' ' || start_year || '-' || RIGHT(end_year::text, 2)
WHERE start_year IS NOT NULL;
UPDATE students s SET last_upgrade_revision = b.last_revision
FROM academic_batches b WHERE s.batch_id = b.id;

DROP TRIGGER trg_clear_batch_on_program_change ON students;
CREATE FUNCTION assign_automatic_student_batch() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
  ON CONFLICT (program, start_year) DO UPDATE SET program = EXCLUDED.program
  RETURNING id INTO NEW.batch_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_assign_automatic_student_batch
BEFORE INSERT OR UPDATE OF program, third_semester_year, batch_id ON students
FOR EACH ROW EXECUTE FUNCTION assign_automatic_student_batch();

-- Keep known cohorts, and infer the remaining students once from the academic cycle.
-- Subsequent semester upgrades never recalculate this persisted year.
UPDATE students s SET third_semester_year = COALESCE(
  (SELECT start_year + 1 FROM academic_batches b WHERE b.id = s.batch_id),
  (SELECT academic_year FROM academic_settings WHERE id) - ((s.semester - 1) / 2) + 1);

CREATE TABLE subject_teaching_assistants (
  subject_id TEXT NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  PRIMARY KEY(subject_id, teacher_id)
);
CREATE INDEX idx_subject_teaching_assistants_teacher ON subject_teaching_assistants(teacher_id);
INSERT INTO subject_teaching_assistants(subject_id, teacher_id)
SELECT subject_id, assistant_id FROM subjects WHERE assistant_id IS NOT NULL AND assistant_id IS DISTINCT FROM teacher_id;

CREATE OR REPLACE FUNCTION can_teach(subject_key TEXT, teacher_key UUID) RETURNS BOOLEAN
LANGUAGE SQL STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM subjects s CROSS JOIN academic_settings a
    WHERE s.subject_id = subject_key AND (s.teacher_id = teacher_key OR EXISTS (
      SELECT 1 FROM subject_teaching_assistants ta WHERE ta.subject_id = s.subject_id AND ta.teacher_id = teacher_key))
    AND (a.parity IS NULL OR s.semester % 2 = CASE a.parity WHEN 'even' THEN 0 ELSE 1 END));
$$;
