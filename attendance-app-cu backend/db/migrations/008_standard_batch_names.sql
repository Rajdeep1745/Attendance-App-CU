-- Allow one atomic programme rename across batches and their student profiles.
ALTER TABLE students ALTER CONSTRAINT students_batch_program_fk DEFERRABLE INITIALLY IMMEDIATE;
CREATE FUNCTION standardize_batch_name() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.start_year IS NOT NULL AND NEW.end_year IS NOT NULL THEN
    NEW.name = NEW.program || ' ' || NEW.start_year || '-' || RIGHT(NEW.end_year::text, 2);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER standardize_batch_name BEFORE INSERT OR UPDATE OF program, start_year, end_year, name
ON academic_batches FOR EACH ROW EXECUTE FUNCTION standardize_batch_name();
UPDATE academic_batches SET name = program || ' ' || start_year || '-' || RIGHT(end_year::text, 2)
WHERE start_year IS NOT NULL AND end_year IS NOT NULL;
