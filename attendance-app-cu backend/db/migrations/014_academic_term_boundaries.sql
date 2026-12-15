-- Keep each cycle's boundary after the next cycle is selected.
CREATE TABLE academic_terms (
  revision INTEGER PRIMARY KEY,
  academic_year INTEGER NOT NULL CHECK (academic_year BETWEEN 1900 AND 2200),
  parity TEXT CHECK (parity IN ('even', 'odd')),
  start_month DATE CHECK (EXTRACT(DAY FROM start_month) = 1),
  requires_upgrade BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO academic_terms(revision, academic_year, parity)
SELECT revision, academic_year, parity FROM academic_settings;

ALTER TABLE students ADD COLUMN term_revision INTEGER REFERENCES academic_terms(revision);
UPDATE students SET term_revision = (SELECT revision FROM academic_settings);
ALTER TABLE students ALTER COLUMN term_revision SET NOT NULL;
ALTER TABLE student_attendances ADD COLUMN term_revision INTEGER REFERENCES academic_terms(revision);
-- Earlier semesters remain untouched. Only the existing current semester is adopted.
UPDATE student_attendances a SET term_revision = s.term_revision
FROM students s WHERE a.student_id = s.student_id
  AND a.program = s.program AND a.semester = s.semester;
CREATE INDEX student_attendance_term_idx ON student_attendances(term_revision, student_id, subject_id, date);

CREATE VIEW current_student_attendances AS
SELECT a.* FROM student_attendances a
JOIN students s ON s.student_id = a.student_id
JOIN academic_terms term ON term.revision = a.term_revision
JOIN academic_settings cycle ON cycle.revision = term.revision
WHERE s.status = 'active' AND s.term_revision = a.term_revision
  AND a.program = s.program AND a.semester = s.semester
  AND term.start_month IS NOT NULL AND a.date >= term.start_month
  AND (term.parity IS NULL OR s.semester % 2 = CASE term.parity WHEN 'even' THEN 0 ELSE 1 END);

CREATE VIEW current_term_enrollments AS
SELECT e.* FROM enrollments e
JOIN students s ON s.student_id=e.student_id
JOIN academic_settings cycle ON cycle.revision=s.term_revision
WHERE s.status='active';

CREATE VIEW current_term_subject_attendances AS
SELECT a.subject_id, a.date,
  ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / COUNT(*)) AS attendance_percentage,
  COUNT(*) FILTER (WHERE a.present) AS presences
FROM current_student_attendances a
JOIN enrollments e ON e.student_id = a.student_id AND e.subject_id = a.subject_id
JOIN subjects su ON su.subject_id = a.subject_id
WHERE su.program = a.program AND su.semester = a.semester
GROUP BY a.subject_id, a.date;

CREATE FUNCTION assign_existing_student_batch() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.batch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM academic_batches WHERE id = NEW.batch_id AND program = NEW.program
  ) THEN
    RAISE EXCEPTION 'Select an existing batch for this programme. Create the first students in Batches.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_assign_automatic_student_batch ON students;
CREATE TRIGGER trg_assign_existing_student_batch
BEFORE INSERT OR UPDATE OF program, batch_id ON students
FOR EACH ROW EXECUTE FUNCTION assign_existing_student_batch();

CREATE FUNCTION assign_student_academic_term() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT revision INTO NEW.term_revision FROM academic_settings;
  ELSIF OLD.program IS DISTINCT FROM NEW.program OR OLD.semester IS DISTINCT FROM NEW.semester THEN
    SELECT revision INTO NEW.term_revision FROM academic_settings;
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.term_revision IS DISTINCT FROM NEW.term_revision
    OR OLD.program IS DISTINCT FROM NEW.program OR OLD.semester IS DISTINCT FROM NEW.semester
    OR OLD.status IS DISTINCT FROM NEW.status) THEN
    NEW.attendance_percentage = 0;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_reset_current_semester_attendance ON students;
CREATE TRIGGER trg_assign_student_academic_term
BEFORE INSERT OR UPDATE OF program, semester, status, term_revision ON students
FOR EACH ROW EXECUTE FUNCTION assign_student_academic_term();

CREATE FUNCTION capture_term_attendance() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  student students%ROWTYPE;
  term academic_terms%ROWTYPE;
BEGIN
  SELECT * INTO student FROM students WHERE student_id = NEW.student_id FOR UPDATE;
  SELECT t.* INTO term FROM academic_terms t JOIN academic_settings cycle ON cycle.revision = t.revision;
  IF student.status <> 'active' OR student.term_revision IS DISTINCT FROM term.revision
    OR NOT EXISTS (SELECT 1 FROM enrollments e JOIN subjects su ON su.subject_id = e.subject_id
      WHERE e.student_id = NEW.student_id AND e.subject_id = NEW.subject_id
        AND su.program = student.program AND su.semester = student.semester)
    OR (term.parity IS NOT NULL AND student.semester % 2 <> CASE term.parity WHEN 'even' THEN 0 ELSE 1 END) THEN
    RAISE EXCEPTION 'Student is not enrolled in this subject for the current academic cycle' USING ERRCODE = '23514';
  END IF;
  IF term.start_month IS NULL THEN
    RAISE EXCEPTION 'The admin must save the semester start month before attendance can be recorded' USING ERRCODE = '23514';
  END IF;
  IF NEW.date < term.start_month THEN
    RAISE EXCEPTION 'Attendance cannot be before the semester start month (%)', TO_CHAR(term.start_month, 'YYYY-MM') USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.term_revision IS DISTINCT FROM term.revision THEN
    RAISE EXCEPTION 'Attendance from an earlier academic cycle cannot be overwritten' USING ERRCODE = '23514';
  END IF;
  NEW.program = student.program;
  NEW.semester = student.semester;
  NEW.term_revision = term.revision;
  RETURN NEW;
END;
$$;
DROP TRIGGER capture_attendance_semester ON student_attendances;
CREATE TRIGGER capture_term_attendance
BEFORE INSERT OR UPDATE OF present, date, subject_id, student_id ON student_attendances
FOR EACH ROW EXECUTE FUNCTION capture_term_attendance();

CREATE FUNCTION refresh_term_attendance() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  previous_student UUID;
  current_student UUID;
BEGIN
  IF TG_OP <> 'INSERT' THEN previous_student = OLD.student_id; END IF;
  IF TG_OP <> 'DELETE' THEN current_student = NEW.student_id; END IF;
  UPDATE students s SET attendance_percentage = (
    SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
    FROM current_student_attendances a WHERE a.student_id = s.student_id
  ) WHERE s.student_id IN (previous_student, current_student);
  RETURN NULL;
END;
$$;
DROP TRIGGER trg_refresh_current_semester_attendance ON student_attendances;
CREATE TRIGGER trg_refresh_term_attendance
AFTER INSERT OR UPDATE OR DELETE ON student_attendances
FOR EACH ROW EXECUTE FUNCTION refresh_term_attendance();

-- Existing installations require the administrator to configure their first boundary.
UPDATE students SET attendance_percentage = 0;

CREATE FUNCTION sync_term_student_enrollments()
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
    SELECT COUNT(*) FROM enrollments e JOIN students st ON st.student_id=e.student_id
    WHERE e.subject_id=su.subject_id AND st.status='active'
      AND st.term_revision=(SELECT revision FROM academic_settings)
  );

  RETURN NEW;
END;
$$;

CREATE FUNCTION sync_term_subject_enrollments()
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
    SELECT COUNT(*) FROM enrollments e JOIN students st ON st.student_id=e.student_id
    WHERE e.subject_id=NEW.subject_id AND st.status='active'
      AND st.term_revision=(SELECT revision FROM academic_settings)
  )
  WHERE subject_id = NEW.subject_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER trg_sync_student_enrollments ON students;
CREATE TRIGGER trg_sync_student_enrollments
AFTER INSERT OR UPDATE OF program, semester, status, term_revision ON students
FOR EACH ROW EXECUTE FUNCTION sync_term_student_enrollments();

DROP TRIGGER trg_sync_subject_enrollments ON subjects;
CREATE TRIGGER trg_sync_subject_enrollments
AFTER INSERT OR UPDATE OF program, semester ON subjects
FOR EACH ROW EXECUTE FUNCTION sync_term_subject_enrollments();
