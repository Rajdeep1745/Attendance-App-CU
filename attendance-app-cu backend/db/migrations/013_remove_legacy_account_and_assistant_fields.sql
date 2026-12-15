-- Teaching-team authorization already uses subject_teaching_assistants.
-- Dropping the legacy foreign key column also removes its redundant index.
ALTER TABLE subjects DROP COLUMN assistant_id;

-- Password changes are optional; authentication does not read this flag.
ALTER TABLE users DROP COLUMN must_change_password;
