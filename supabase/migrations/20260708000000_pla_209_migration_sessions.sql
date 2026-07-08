-- PLA-209: Durable migration sessions — replace stateless AES-GCM blob with DB-backed sessions.
-- The service_role_key is encrypted at rest via MIGRATION_SESSION_SECRET; the client holds
-- only an opaque signed UUID handle. Sessions auto-expire after 2 hours and can be revoked.

set lock_timeout = '10s';
set statement_timeout = '30s';

CREATE TABLE migration_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_url text NOT NULL,
  encrypted_service_role_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 hours'),
  revoked_at timestamptz
);
