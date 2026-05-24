-- PLA-640: Add PlayaOS org/profile claims to Supabase OAuth access tokens.
--
-- Supabase Auth calls this function before issuing a JWT. OAuth Server tokens
-- include the OAuth client_id in `event.claims.client_id`; PlayaOS maps that
-- client back to an org, then maps the Supabase auth user to that org's
-- profile. Direct platform/login tokens do not have a client_id, so they pass
-- through unchanged.

CREATE OR REPLACE FUNCTION public.current_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN (auth.jwt() ->> 'org_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (auth.jwt() ->> 'org_id')::uuid
    WHEN (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text)) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.current_supabase_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN (auth.jwt() ->> 'sub') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (auth.jwt() ->> 'sub')::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN (auth.jwt() ->> 'profile_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (auth.jwt() ->> 'profile_id')::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  claims jsonb := event -> 'claims';
  oauth_client_id text := nullif(claims ->> 'client_id', '');
  playa_org_id uuid;
  playa_profile_id uuid;
  playa_role text;
BEGIN
  IF oauth_client_id IS NULL THEN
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

GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
GRANT SELECT ON TABLE public.oauth_clients TO supabase_auth_admin;
GRANT SELECT ON TABLE public.profiles TO supabase_auth_admin;

REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) FROM authenticated, anon, public;

ALTER FUNCTION public.current_org_id() SET search_path = 'public, pg_temp';
ALTER FUNCTION public.current_supabase_user_id() SET search_path = 'public, pg_temp';
ALTER FUNCTION public.current_profile_id() SET search_path = 'public, pg_temp';
ALTER FUNCTION public.custom_access_token_hook(jsonb) SET search_path = 'public, pg_temp';

DROP POLICY IF EXISTS "oauth_clients_select_auth_hook" ON public.oauth_clients;
CREATE POLICY "oauth_clients_select_auth_hook" ON public.oauth_clients
  FOR SELECT TO supabase_auth_admin
  USING (true);

DROP POLICY IF EXISTS "profiles_select_auth_hook" ON public.profiles;
CREATE POLICY "profiles_select_auth_hook" ON public.profiles
  FOR SELECT TO supabase_auth_admin
  USING (true);

COMMENT ON FUNCTION public.custom_access_token_hook(jsonb) IS
  'Supabase Auth custom access token hook that maps OAuth client_id + Supabase user_id to PlayaOS org/profile JWT claims.';

COMMENT ON FUNCTION public.current_supabase_user_id() IS
  'Returns the Supabase Auth user UUID from the JWT sub claim when present.';

COMMENT ON FUNCTION public.current_profile_id() IS
  'Returns the PlayaOS profile UUID injected by the Supabase custom access token hook.';
