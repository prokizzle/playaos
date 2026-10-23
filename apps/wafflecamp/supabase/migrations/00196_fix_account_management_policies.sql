-- Fix RLS policies to use is_admin() helper for consistency
DROP POLICY "Admins can manage merge logs" ON account_merge_logs;
CREATE POLICY "Admins can manage merge logs"
  ON account_merge_logs FOR ALL
  USING (is_admin());

DROP POLICY "Admins can manage dismissed duplicates" ON dismissed_duplicates;
CREATE POLICY "Admins can manage dismissed duplicates"
  ON dismissed_duplicates FOR ALL
  USING (is_admin());

-- Fix transfer_auth_identities NULL safety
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
    COALESCE(raw_app_meta_data, '{}'::jsonb),
    '{providers}',
    COALESCE(
      (
        SELECT jsonb_agg(DISTINCT provider)
        FROM auth.identities
        WHERE user_id = target_user_id
      ),
      '[]'::jsonb
    )
  )
  WHERE id = target_user_id;
END;
$$;
