-- notification_reads: per-user read tracking for notification inbox
CREATE TABLE notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notification_log(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, user_id)
);

-- Index for fast lookup by user
CREATE INDEX idx_notification_reads_user_id ON notification_reads(user_id);

-- RLS
ALTER TABLE notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own notification reads"
  ON notification_reads FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own notification reads"
  ON notification_reads FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- RPC: get notifications for a user (newest first, limit 100)
-- Enforces auth.uid() = uid to prevent cross-user data access
-- Includes SET search_path = '' (SECURITY DEFINER safety) and role-based broadcast support.
CREATE OR REPLACE FUNCTION get_user_notifications(uid uuid)
RETURNS TABLE (
  id uuid,
  category text,
  title text,
  body text,
  data jsonb,
  sent_at timestamptz,
  created_at timestamptz,
  read_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_role text;
BEGIN
  IF uid != auth.uid() THEN
    RAISE EXCEPTION 'Access denied: uid must match authenticated user';
  END IF;

  SELECT CASE WHEN role = 'super_admin' THEN 'admin' ELSE role END
    INTO v_user_role
    FROM public.profiles WHERE id = uid;

  RETURN QUERY
  SELECT
    nl.id,
    nl.category,
    nl.title,
    nl.body,
    nl.data,
    nl.sent_at,
    nl.created_at,
    nr.read_at
  FROM public.notification_log nl
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = nl.id AND nr.user_id = uid
  WHERE nl.status = 'sent'
    AND (
      uid = ANY(nl.user_ids)
      OR (
        nl.user_ids = '{}'
        AND (
          nl.data->>'audience' = 'all'
          OR nl.data->>'audience' = v_user_role
        )
      )
    )
  ORDER BY nl.created_at DESC
  LIMIT 100;
END;
$$;

-- RPC: count unread notifications for a user
-- Enforces auth.uid() = uid to prevent cross-user data access
-- Includes SET search_path = '' (SECURITY DEFINER safety) and role-based broadcast support.
CREATE OR REPLACE FUNCTION unread_notification_count(uid uuid)
RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_role text;
BEGIN
  IF uid != auth.uid() THEN
    RAISE EXCEPTION 'Access denied: uid must match authenticated user';
  END IF;

  SELECT CASE WHEN role = 'super_admin' THEN 'admin' ELSE role END
    INTO v_user_role
    FROM public.profiles WHERE id = uid;

  RETURN (
    SELECT count(*)::integer
    FROM public.notification_log nl
    WHERE nl.status = 'sent'
      AND (
        uid = ANY(nl.user_ids)
        OR (
          nl.user_ids = '{}'
          AND (
            nl.data->>'audience' = 'all'
            OR nl.data->>'audience' = v_user_role
          )
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.notification_reads nr
        WHERE nr.notification_id = nl.id AND nr.user_id = uid
      )
  );
END;
$$;
