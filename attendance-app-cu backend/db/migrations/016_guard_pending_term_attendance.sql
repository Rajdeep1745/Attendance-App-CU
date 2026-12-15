-- A start month can be configured before an upgrade without opening attendance.
CREATE FUNCTION guard_pending_term_attendance() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM academic_terms term
    JOIN academic_settings cycle ON cycle.revision=term.revision
    WHERE term.requires_upgrade
  ) THEN
    RAISE EXCEPTION 'Upgrade students before recording attendance for the new academic cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER before_term_attendance_upgrade
BEFORE INSERT OR UPDATE OF present, date, subject_id, student_id ON student_attendances
FOR EACH ROW EXECUTE FUNCTION guard_pending_term_attendance();
