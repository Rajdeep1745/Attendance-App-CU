-- Preserve the academic context of dated records across semester upgrades.
ALTER TABLE student_attendances ADD COLUMN program TEXT;
ALTER TABLE student_attendances ADD COLUMN semester INTEGER;
UPDATE student_attendances a SET program = su.program, semester = su.semester
FROM subjects su WHERE su.subject_id = a.subject_id;
ALTER TABLE student_attendances ALTER COLUMN program SET NOT NULL;
ALTER TABLE student_attendances ALTER COLUMN semester SET NOT NULL;
CREATE FUNCTION capture_attendance_semester() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  SELECT program, semester INTO NEW.program, NEW.semester FROM subjects WHERE subject_id = NEW.subject_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_attendance_semester BEFORE INSERT OR UPDATE OF subject_id, student_id
ON student_attendances FOR EACH ROW EXECUTE FUNCTION capture_attendance_semester();
CREATE INDEX student_attendance_semester_idx ON student_attendances(student_id, program, semester);
