-- Student markers already prevent duplicate upgrades; the batch marker is redundant.
ALTER TABLE academic_batches DROP COLUMN last_revision;

-- Repair cached totals using only attendance captured in the current semester.
UPDATE students st SET attendance_percentage = CASE WHEN st.status = 'active' THEN (
  SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
  FROM student_attendances a
  WHERE a.student_id = st.student_id AND a.program = st.program AND a.semester = st.semester
) ELSE 0 END;

CREATE FUNCTION reset_current_semester_attendance() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.program IS DISTINCT FROM NEW.program
    OR OLD.semester IS DISTINCT FROM NEW.semester
    OR OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.attendance_percentage = 0;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_reset_current_semester_attendance
BEFORE UPDATE OF program, semester, status ON students
FOR EACH ROW EXECUTE FUNCTION reset_current_semester_attendance();

-- Keep direct database attendance edits consistent with application writes.
CREATE FUNCTION refresh_current_semester_attendance() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  previous_student UUID;
  current_student UUID;
BEGIN
  IF TG_OP <> 'INSERT' THEN previous_student = OLD.student_id; END IF;
  IF TG_OP <> 'DELETE' THEN current_student = NEW.student_id; END IF;
  UPDATE students st SET attendance_percentage = CASE WHEN st.status = 'active' THEN (
    SELECT COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE a.present) / NULLIF(COUNT(*), 0), 1), 0)
    FROM student_attendances a
    WHERE a.student_id = st.student_id AND a.program = st.program AND a.semester = st.semester
  ) ELSE 0 END
  WHERE st.student_id IN (previous_student, current_student);
  RETURN NULL;
END;
$$;
CREATE TRIGGER trg_refresh_current_semester_attendance
AFTER INSERT OR UPDATE OR DELETE ON student_attendances
FOR EACH ROW EXECUTE FUNCTION refresh_current_semester_attendance();
