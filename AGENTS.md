# Database schema maintenance

- Keep `attendance-app-cu backend/db/schema.sql` synchronized with every database schema change.
- The schema file must create the complete current database on a fresh system without executing migration files.
- Include current tables, constraints, indexes, functions, triggers, views and required singleton settings.
- When adding a migration, also update the schema snapshot and its `schema_migrations` baseline so startup does not replay changes already present in a fresh installation.
- Preserve versioned migrations for upgrading existing databases.
