-- PLA-344: enable and configure pgaudit for compliance audit logging.
-- pgaudit is already in shared_preload_libraries on Supabase images; this
-- creates the extension. Database-level GUCs (pgaudit.log=…) require a role
-- that can set custom GUC classes (supabase_admin locally; often Dashboard
-- custom config or support on hosted). Failures are non-fatal so migrations
-- still apply under the standard migrator role. See docs/runbooks/pgaudit.md.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS pgaudit;

DO $cfg$
BEGIN
  -- Best-effort: session defaults for all new connections to this database.
  EXECUTE $sql$ALTER DATABASE postgres SET pgaudit.log = 'write, ddl, role'$sql$;
  EXECUTE $sql$ALTER DATABASE postgres SET pgaudit.log_catalog = off$sql$;
  EXECUTE $sql$ALTER DATABASE postgres SET pgaudit.log_parameter = on$sql$;
  EXECUTE $sql$ALTER DATABASE postgres SET pgaudit.log_relation = on$sql$;
  EXECUTE $sql$ALTER DATABASE postgres SET pgaudit.log_statement_once = off$sql$;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'PLA-344: pgaudit GUCs not settable as % — configure via Dashboard / support (see docs/runbooks/pgaudit.md)', current_user;
  WHEN OTHERS THEN
    RAISE NOTICE 'PLA-344: pgaudit GUC apply skipped: %', SQLERRM;
END;
$cfg$;

COMMENT ON EXTENSION pgaudit IS
  'PLA-344: session audit logging (write/ddl/role). Query via Postgres logs / Log Drains — see docs/runbooks/pgaudit.md.';
