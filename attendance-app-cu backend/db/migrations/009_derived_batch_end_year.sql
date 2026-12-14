-- Batch duration follows the programme catalogue: two semesters per year.
CREATE OR REPLACE FUNCTION standardize_batch_name() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  course_years INTEGER;
BEGIN
  IF NEW.start_year IS NOT NULL THEN
    SELECT CEIL(MAX(semester) / 2.0)::int INTO course_years
    FROM academic_programme_semesters WHERE program = NEW.program;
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
UPDATE academic_batches b SET end_year = end_year
WHERE start_year IS NOT NULL AND EXISTS (
  SELECT 1 FROM academic_programme_semesters p WHERE p.program = b.program
);
