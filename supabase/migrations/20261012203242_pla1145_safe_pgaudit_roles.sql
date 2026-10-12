-- PLA-1145: Supabase supports pgAudit role defaults; database-level best-effort config was inert.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

DO $audit$
DECLARE
  actor text;
  actor_id oid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit') THEN
    RAISE EXCEPTION 'pgAudit must be installed before configuring application audit roles';
  END IF;
  FOREACH actor IN ARRAY ARRAY['postgres', 'rls_client', 'authenticator'] LOOP
    SELECT oid INTO STRICT actor_id FROM pg_roles WHERE rolname = actor;
    -- The original best-effort migration can enable parameter logging on local superuser stacks.
    -- Hosted Supabase defaults it off and disallows changing it. Only correct unsafe overrides
    -- when present; fail rather than silently enable auditing with bind-value logging.
    IF current_setting('pgaudit.log_parameter')::boolean OR EXISTS (
      SELECT 1 FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) cfg
      WHERE s.setrole IN (0, actor_id)
        AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
        AND split_part(cfg, '=', 1) = 'pgaudit.log_parameter'
        AND lower(split_part(cfg, '=', 2)) IN ('on', 'true', 'yes', '1')
    ) THEN
      EXECUTE format('ALTER ROLE %I IN DATABASE %I SET pgaudit.log_parameter = off', actor, current_database());
    END IF;
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET pgaudit.log_statement = off', actor, current_database());
    -- Avoid duplicate, unredacted core DDL logging for these same login roles.
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET log_statement = none', actor, current_database());
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET pgaudit.log_catalog = off', actor, current_database());
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET pgaudit.log_relation = on', actor, current_database());
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET pgaudit.log = %L', actor, current_database(), 'write, ddl, role');
  END LOOP;
END;
$audit$;
-- Database-specific role defaults outrank generic role/database overrides.
-- Defaults apply on new login sessions, not SET ROLE and not existing pooled sessions.
