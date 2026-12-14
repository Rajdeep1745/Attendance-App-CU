CREATE TABLE academic_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  parity TEXT CHECK (parity IN ('even', 'odd')),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO academic_settings(id) VALUES (TRUE);

CREATE TABLE academic_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  program TEXT NOT NULL,
  last_revision INTEGER NOT NULL DEFAULT 0,
  UNIQUE(program, name),
  UNIQUE(id, program)
);
ALTER TABLE students ADD COLUMN batch_id UUID REFERENCES academic_batches(id);
ALTER TABLE students ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'passed'));
ALTER TABLE students ADD CONSTRAINT students_batch_program_fk
  FOREIGN KEY(batch_id, program) REFERENCES academic_batches(id, program);
-- Programme edits still work; the administrator can assign the new cohort later.
CREATE FUNCTION clear_batch_on_program_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.batch_id = NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_clear_batch_on_program_change BEFORE UPDATE OF program ON students
FOR EACH ROW WHEN (OLD.program IS DISTINCT FROM NEW.program)
EXECUTE FUNCTION clear_batch_on_program_change();
ALTER TABLE subjects ADD COLUMN assistant_id UUID REFERENCES teachers(teacher_id) ON DELETE SET NULL;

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

-- Passed students retain their final semester but no longer have enrollments.
-- Legacy functions may belong to the database administrator. Create functions
-- owned by the migration role rather than replacing another role's objects.
CREATE FUNCTION sync_current_student_enrollments()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM enrollments e USING subjects su
  WHERE e.subject_id = su.subject_id AND e.student_id = NEW.student_id
    AND (NEW.status = 'passed' OR su.program <> NEW.program OR su.semester <> NEW.semester);
  INSERT INTO enrollments(student_id, subject_id)
  SELECT NEW.student_id, su.subject_id FROM subjects su
  WHERE NEW.status = 'active' AND su.program = NEW.program AND su.semester = NEW.semester
  ON CONFLICT DO NOTHING;
  UPDATE subjects su SET total_students = (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = su.subject_id);
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_sync_student_enrollments ON students;
CREATE TRIGGER trg_sync_student_enrollments AFTER INSERT OR UPDATE OF program, semester, status
ON students FOR EACH ROW EXECUTE FUNCTION sync_current_student_enrollments();

CREATE FUNCTION sync_current_subject_enrollments()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM enrollments e USING students st
  WHERE e.student_id = st.student_id AND e.subject_id = NEW.subject_id
    AND (st.status = 'passed' OR st.program <> NEW.program OR st.semester <> NEW.semester);
  INSERT INTO enrollments(student_id, subject_id)
  SELECT st.student_id, NEW.subject_id FROM students st
  WHERE st.status = 'active' AND st.program = NEW.program AND st.semester = NEW.semester
  ON CONFLICT DO NOTHING;
  UPDATE subjects SET total_students = (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = NEW.subject_id)
  WHERE subject_id = NEW.subject_id;
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_sync_subject_enrollments ON subjects;
CREATE TRIGGER trg_sync_subject_enrollments AFTER INSERT OR UPDATE OF program, semester
ON subjects FOR EACH ROW EXECUTE FUNCTION sync_current_subject_enrollments();

CREATE INDEX idx_students_batch ON students(batch_id);
CREATE INDEX idx_subjects_assistant ON subjects(assistant_id);

-- Serialize enrollment with upgrades and reject stale or passed memberships.
CREATE FUNCTION validate_current_enrollment() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
CREATE TRIGGER trg_validate_current_enrollment BEFORE INSERT OR UPDATE ON enrollments
FOR EACH ROW EXECUTE FUNCTION validate_current_enrollment();

-- Shared predicate keeps teacher and assistant authorization consistent in both clients.
CREATE FUNCTION can_teach(subject_key TEXT, teacher_key UUID) RETURNS BOOLEAN
LANGUAGE SQL STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM subjects s CROSS JOIN academic_settings a
    WHERE s.subject_id = subject_key AND (s.teacher_id = teacher_key OR s.assistant_id = teacher_key)
    AND (a.parity IS NULL OR s.semester % 2 = CASE a.parity WHEN 'even' THEN 0 ELSE 1 END));
$$;
