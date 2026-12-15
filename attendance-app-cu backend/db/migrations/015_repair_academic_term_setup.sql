-- Repair databases that already recorded an earlier version of migration 014.
-- Never replay that migration: it adopts attendance and resets cached totals.
ALTER TABLE academic_terms ADD COLUMN IF NOT EXISTS requires_upgrade BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE academic_terms term SET requires_upgrade = TRUE
FROM academic_settings cycle WHERE term.revision=cycle.revision AND term.start_month IS NULL
  AND term.parity IS NOT NULL
  AND EXISTS (SELECT 1 FROM students s WHERE s.status='active'
    AND s.last_upgrade_revision < cycle.revision
    AND s.semester % 2 <> CASE term.parity WHEN 'even' THEN 0 ELSE 1 END)
  AND NOT EXISTS (SELECT 1 FROM students s WHERE s.term_revision=cycle.revision
    AND s.last_upgrade_revision=cycle.revision AND cycle.revision > 0);

DO $repair$
BEGIN
  IF to_regclass('current_term_enrollments') IS NULL THEN
    EXECUTE $view$CREATE VIEW current_term_enrollments AS
      SELECT e.* FROM enrollments e
      JOIN students s ON s.student_id=e.student_id
      JOIN academic_settings cycle ON cycle.revision=s.term_revision
      WHERE s.status='active'$view$;
  END IF;
END;
$repair$;

CREATE FUNCTION sync_dated_student_enrollments()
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

CREATE FUNCTION sync_dated_subject_enrollments()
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
FOR EACH ROW EXECUTE FUNCTION sync_dated_student_enrollments();

DROP TRIGGER trg_sync_subject_enrollments ON subjects;
CREATE TRIGGER trg_sync_subject_enrollments
AFTER INSERT OR UPDATE OF program, semester ON subjects
FOR EACH ROW EXECUTE FUNCTION sync_dated_subject_enrollments();
