-- PLA-961 (ADR-055 Slice 1): org-less personal MCP OAuth client kind (Option A).
--
-- The hosted /mcp resource server authorizes the gift-layer "personal account",
-- which has NO org. ADR-019 provisioning required `org_id NOT NULL`, and the
-- ADR-020 custom-access-token hook injects org by `client_id -> org` — both
-- contradict an org-less token. Resolution (Option A): a dedicated
-- `type = 'mcp_personal'` client kind (secret-less, like a public client) that
-- may be org-less. Only personal clients may omit an org; every other client
-- still requires one.

set lock_timeout = '2s';
set statement_timeout = '30s';

-- 1. Allow a personal MCP client to be org-less. Intentional — the whole point
--    of the mcp_personal kind (the personal-org CHECK below keeps every other
--    client org-scoped).
-- squawk-ignore ban-drop-not-null
ALTER TABLE public.oauth_clients ALTER COLUMN org_id DROP NOT NULL;

-- NB: this migration runs in a single transaction (see .squawk.toml
-- assume_in_transaction), so the NOT VALID / VALIDATE-in-a-separate-transaction
-- split isn't available. `oauth_clients` holds a handful of rows (one OAuth
-- client per camp), so the validating scan's brief write lock is negligible —
-- suppress constraint-missing-not-valid inline, matching prior migrations.

-- 2. Admit the new client type.
ALTER TABLE public.oauth_clients DROP CONSTRAINT IF EXISTS oauth_clients_type_check;
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.oauth_clients ADD CONSTRAINT oauth_clients_type_check
  CHECK (type = ANY (ARRAY['public'::text, 'confidential'::text, 'mcp_personal'::text]));

-- 3. `mcp_personal` carries no client secret (same posture as `public`).
ALTER TABLE public.oauth_clients DROP CONSTRAINT IF EXISTS oauth_clients_check;
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.oauth_clients ADD CONSTRAINT oauth_clients_check
  CHECK (
    (
      (type = ANY (ARRAY['public'::text, 'mcp_personal'::text]))
      AND client_secret_hash IS NULL
      AND client_secret_ref IS NULL
    )
    OR (
      type = 'confidential'::text
      AND (client_secret_hash IS NOT NULL OR client_secret_ref IS NOT NULL)
    )
  );

-- 4. Bind org-nullness to the client kind exactly: a personal MCP client is
--    org-less (org_id IS NULL) and every other client is org-scoped (org_id
--    NOT NULL). Enforcing both directions stops a normal client from silently
--    losing its org AND stops a personal client from carrying an org it would
--    never use (the hook short-circuits mcp_personal, so an org there is dead,
--    misleading data that could slip into org-scoped lookups).
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.oauth_clients ADD CONSTRAINT oauth_clients_personal_org_check
  CHECK (
    (type = 'mcp_personal'::text AND org_id IS NULL)
    OR (type <> 'mcp_personal'::text AND org_id IS NOT NULL)
  );

-- 5. Hook: emit an org-less token for a personal MCP client. The prior version
--    already returned `event` unchanged when the org JOIN found no match (a
--    NULL `org_id` never joins), so an org-less client was handled implicitly —
--    make it explicit and intentional (and robust to a future NULL-org profile
--    accidentally matching). Direct platform/login tokens (no client_id) and
--    org-scoped OAuth clients are unchanged.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  claims jsonb := event -> 'claims';
  oauth_client_id text := nullif(claims ->> 'client_id', '');
  client_type text;
  playa_org_id uuid;
  playa_profile_id uuid;
  playa_role text;
BEGIN
  -- Direct platform/login tokens have no client_id.
  IF oauth_client_id IS NULL THEN
    RETURN event;
  END IF;

  SELECT c.type
  INTO client_type
  FROM public.oauth_clients c
  WHERE c.revoked_at IS NULL
    AND (c.supabase_client_id = oauth_client_id OR c.client_id = oauth_client_id)
  LIMIT 1;

  -- Org-less personal MCP client: emit the token as-is (no org/profile claims).
  IF client_type = 'mcp_personal' THEN
    RETURN event;
  END IF;

  SELECT c.org_id, p.id, p.role
  INTO playa_org_id, playa_profile_id, playa_role
  FROM public.oauth_clients c
  INNER JOIN public.profiles p
    ON p.org_id = c.org_id
   AND p.supabase_user_id = (event ->> 'user_id')::uuid
  WHERE c.revoked_at IS NULL
    AND (
      c.supabase_client_id = oauth_client_id
      OR c.client_id = oauth_client_id
    )
  LIMIT 1;

  IF playa_org_id IS NULL THEN
    RETURN event;
  END IF;

  claims = jsonb_set(claims, '{org_id}', to_jsonb(playa_org_id::text), true);
  claims = jsonb_set(claims, '{profile_id}', to_jsonb(playa_profile_id::text), true);
  claims = jsonb_set(claims, '{profile_role}', to_jsonb(playa_role), true);

  RETURN jsonb_set(event, '{claims}', claims, true);
END;
$$;

-- Re-pin search_path: CREATE OR REPLACE resets per-function settings, so restore
-- the hardening from 20260524052000 / 20260617030000 — an auth hook must not be
-- exposed to search_path shadowing of public.oauth_clients / public.profiles.
-- (Ownership + GRANT/REVOKE survive REPLACE and don't need re-applying.)
ALTER FUNCTION public.custom_access_token_hook(jsonb) SET search_path = public, pg_temp;

-- Refresh the COMMENT: org/profile claims are no longer always injected.
COMMENT ON FUNCTION public.custom_access_token_hook(jsonb) IS
  'Supabase Auth custom access token hook: maps an OAuth client_id + Supabase user_id to PlayaOS org/profile/role JWT claims. Short-circuits (no claims injected) for direct login tokens (no client_id) and for org-less mcp_personal clients.';
