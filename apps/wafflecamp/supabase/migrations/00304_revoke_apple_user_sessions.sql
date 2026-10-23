SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Apple supplies a subject, not a session JWT. Admin signOut requires a JWT;
-- deleting a banned user's sessions mirrors Supabase Auth's global logout.
CREATE OR REPLACE FUNCTION public.revoke_apple_user_sessions(p_supabase_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- The webhook must ban first. Serialize against concurrent Auth user updates.
  PERFORM 1 FROM auth.users
  WHERE id = p_supabase_user_id AND banned_until > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Apple session revocation requires a banned user' USING ERRCODE = '22023';
  END IF;

  -- Refresh tokens and MFA claims have ON DELETE CASCADE foreign keys.
  DELETE FROM auth.sessions WHERE user_id = p_supabase_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_apple_user_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_apple_user_sessions(uuid) TO service_role;
COMMENT ON FUNCTION public.revoke_apple_user_sessions(uuid) IS
  'Service-only Apple webhook cleanup after a successful Auth Admin ban (context decision 020).';
