-- This block is intentionally read-only and raises on drift so ON_ERROR_STOP is meaningful.
DO $health$
DECLARE
  actor text;
  actor_id oid;
  database_id oid := (SELECT oid FROM pg_database WHERE datname = current_database());
  required record;
  observed text;
  classes text[];
BEGIN
  FOREACH actor IN ARRAY ARRAY['postgres', 'rls_client', 'authenticator'] LOOP
    SELECT oid INTO actor_id FROM pg_roles WHERE rolname = actor;
    IF actor_id IS NULL THEN RAISE EXCEPTION 'Missing pgAudit login role: %', actor; END IF;
    FOR required IN SELECT * FROM (VALUES
      ('pgaudit.log', 'ddl,role,write'), ('pgaudit.log_statement', 'off'),
      ('pgaudit.log_relation', 'on'), ('log_statement', 'none')
    ) checks(key, expected) LOOP
      SELECT split_part(cfg, '=', 2) INTO observed
      FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) cfg
      WHERE s.setrole = actor_id AND s.setdatabase IN (0, database_id)
        AND split_part(cfg, '=', 1) = required.key
      ORDER BY (s.setdatabase = database_id) DESC LIMIT 1;
      IF required.key = 'pgaudit.log' THEN
        SELECT array_agg(btrim(value) ORDER BY btrim(value)) INTO classes
        FROM unnest(string_to_array(lower(observed), ',')) value;
        IF classes IS DISTINCT FROM ARRAY['ddl','role','write']::text[] THEN
          RAISE EXCEPTION 'pgAudit defaults drift for %: %', actor, required.key;
        END IF;
      ELSIF lower(observed) IS DISTINCT FROM required.expected THEN
        RAISE EXCEPTION 'pgAudit defaults drift for %: %', actor, required.key;
      END IF;
    END LOOP;
    SELECT split_part(cfg, '=', 2) INTO observed
    FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) cfg
    WHERE s.setrole IN (0, actor_id) AND s.setdatabase IN (0, database_id)
      AND split_part(cfg, '=', 1) = 'pgaudit.log_parameter'
    ORDER BY (s.setrole = actor_id) DESC, (s.setdatabase = database_id) DESC LIMIT 1;
    IF coalesce(observed, current_setting('pgaudit.log_parameter'))::boolean THEN
      RAISE EXCEPTION 'Unsafe pgAudit parameter logging for %', actor;
    END IF;
  END LOOP;
  -- This check covers the current login only; validate other logins with fresh connections too.
  IF session_user IN ('postgres', 'rls_client', 'authenticator') AND (
    current_setting('pgaudit.log_parameter')::boolean OR
    current_setting('pgaudit.log_statement')::boolean OR
    NOT current_setting('pgaudit.log_relation')::boolean OR
    current_setting('log_statement') <> 'none' OR
    (SELECT array_agg(btrim(value) ORDER BY btrim(value))
      FROM unnest(string_to_array(lower(current_setting('pgaudit.log')), ',')) value)
      IS DISTINCT FROM ARRAY['ddl','role','write']::text[]
  ) THEN
    RAISE EXCEPTION 'Effective pgAudit settings are not active for this login; use a fresh connection';
  END IF;
END;
$health$;

-- Run weekly and after an upgrade, restore or connection-profile change.
-- Checks persisted login-role defaults; effective settings require a FRESH connection as that role.
WITH actors AS (
  SELECT requested.name, r.oid
  FROM (VALUES ('postgres'), ('rls_client'), ('authenticator')) requested(name)
  LEFT JOIN pg_roles r ON r.rolname = requested.name
), configured AS (
  SELECT a.name, split_part(cfg, '=', 1) AS key, split_part(cfg, '=', 2) AS value,
    row_number() OVER (
      PARTITION BY a.name, split_part(cfg, '=', 1)
      ORDER BY (s.setdatabase <> 0) DESC
    ) AS precedence
  FROM actors a
  JOIN pg_db_role_setting s ON s.setrole = a.oid
    AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
  CROSS JOIN LATERAL unnest(s.setconfig) cfg
  WHERE split_part(cfg, '=', 1) IN (
    'pgaudit.log', 'pgaudit.log_parameter', 'pgaudit.log_statement', 'pgaudit.log_relation', 'log_statement'
  )
)
SELECT a.name AS login_role,
  max(c.value) FILTER (WHERE c.key = 'pgaudit.log') AS audit_classes,
  max(c.value) FILTER (WHERE c.key = 'pgaudit.log_statement') AS audit_statement_text,
  max(c.value) FILTER (WHERE c.key = 'pgaudit.log_parameter') AS parameter_override,
  max(c.value) FILTER (WHERE c.key = 'pgaudit.log_relation') AS relation_metadata,
  max(c.value) FILTER (WHERE c.key = 'log_statement') AS core_statement_text
FROM actors a LEFT JOIN configured c ON c.name = a.name AND c.precedence = 1
GROUP BY a.name ORDER BY a.name;

-- Expected: classes write/ddl/role, statement text off, relation metadata on,
-- core statement text none; absent parameter override is valid ONLY if inherited value is off.
-- Any missing role/required value fails the check; do not infer health from extension presence.
SELECT session_user AS login_role, current_user AS effective_role,
  current_setting('pgaudit.log') AS audit_classes,
  current_setting('pgaudit.log_parameter') AS bind_values,
  current_setting('pgaudit.log_statement') AS audit_statement_text,
  current_setting('pgaudit.log_relation') AS relation_metadata,
  current_setting('log_statement') AS core_statement_text;
