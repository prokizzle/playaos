-- RBAC Custom Claims System
-- Injects user role into JWT access token via Supabase auth hook
-- This eliminates the need for DB queries on every request to check roles

-- Role enum type (ordered by privilege level for documentation)
-- Note: We use text in profiles table for flexibility, this enum is for type safety in functions
CREATE TYPE public.app_role AS ENUM ('applicant', 'member', 'admin', 'super_admin');

-- Auth hook to inject role into JWT claims
-- This function is called by Supabase Auth when generating access tokens
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claims jsonb;
  user_role text;
  user_status text;
BEGIN
  -- Get user's role and status from profiles
  SELECT role, status INTO user_role, user_status
  FROM public.profiles
  WHERE id = (event->>'user_id')::uuid;

  -- Get existing claims
  claims := event->'claims';

  -- Inject custom claims
  claims := jsonb_set(claims, '{user_role}', to_jsonb(COALESCE(user_role, 'applicant')));
  claims := jsonb_set(claims, '{user_status}', to_jsonb(COALESCE(user_status, 'registered')));

  -- Update the event with modified claims
  event := jsonb_set(event, '{claims}', claims);

  RETURN event;
END;
$$;

-- Grant execute permission to supabase_auth_admin (required for auth hooks)
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook TO supabase_auth_admin;

-- Revoke from other roles to prevent direct invocation
REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook FROM authenticated, anon, public;

-- Grant read access to profiles for the auth hook
GRANT SELECT ON public.profiles TO supabase_auth_admin;

-- Helper function: Get current user's role from JWT claim
-- Falls back to 'applicant' if no claim exists (e.g., during magic link flow)
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    current_setting('request.jwt.claims', true)::jsonb->>'user_role',
    'applicant'
  );
$$;

-- Helper function: Check if current user has at least the specified role level
-- Implements role hierarchy: super_admin > admin > member > applicant
CREATE OR REPLACE FUNCTION public.has_role(required_role text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_role text;
  role_levels jsonb := '{"applicant": 1, "member": 2, "admin": 3, "super_admin": 4}'::jsonb;
BEGIN
  user_role := public.get_user_role();

  -- Handle unknown roles gracefully
  IF role_levels->>user_role IS NULL THEN
    RETURN false;
  END IF;

  IF role_levels->>required_role IS NULL THEN
    RETURN false;
  END IF;

  RETURN (role_levels->>user_role)::int >= (role_levels->>required_role)::int;
END;
$$;

-- Update is_admin() to use JWT claim instead of DB query
-- Uses CREATE OR REPLACE to preserve RLS policy dependencies
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role('admin');
$$;

-- New helper: Check if current user is super admin
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_role() = 'super_admin';
$$;

-- Grant execute on helper functions to authenticated users
GRANT EXECUTE ON FUNCTION public.get_user_role TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin TO authenticated;

-- Comment for documentation
COMMENT ON FUNCTION public.custom_access_token_hook IS 'Auth hook that injects user role into JWT claims. Enable in Supabase Dashboard > Authentication > Hooks.';
COMMENT ON FUNCTION public.get_user_role IS 'Returns current user role from JWT claims. Use in RLS policies for fast role checks.';
COMMENT ON FUNCTION public.has_role IS 'Checks if user has at least the specified role level. Respects hierarchy: super_admin > admin > member > applicant.';
