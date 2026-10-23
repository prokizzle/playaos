-- Function to get auth metadata (provider, last_sign_in) for a list of user IDs
-- Used by the accounts page to show provider info without exposing auth schema to client
CREATE OR REPLACE FUNCTION get_auth_metadata(user_ids uuid[])
RETURNS TABLE (
  id uuid,
  provider text,
  last_sign_in_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    u.id,
    u.raw_app_meta_data->>'provider' AS provider,
    u.last_sign_in_at
  FROM auth.users u
  WHERE u.id = ANY(user_ids);
$$;

-- Function to transfer auth identities from one user to another
-- Used during account merge to move OAuth identities to the primary account
CREATE OR REPLACE FUNCTION transfer_auth_identities(
  source_user_id uuid,
  target_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Move all identities from source to target
  UPDATE auth.identities
  SET user_id = target_user_id
  WHERE user_id = source_user_id;

  -- Update the target user's raw_app_meta_data to include all providers
  UPDATE auth.users
  SET raw_app_meta_data = jsonb_set(
    raw_app_meta_data,
    '{providers}',
    (
      SELECT jsonb_agg(DISTINCT provider)
      FROM auth.identities
      WHERE user_id = target_user_id
    )
  )
  WHERE id = target_user_id;
END;
$$;

-- Only service role can call these functions
REVOKE ALL ON FUNCTION get_auth_metadata(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_auth_metadata(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION transfer_auth_identities(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION transfer_auth_identities(uuid, uuid) TO service_role;
