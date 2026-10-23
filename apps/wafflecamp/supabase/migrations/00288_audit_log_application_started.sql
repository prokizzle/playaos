-- Auto-log "application started" on every applications INSERT.
-- Mirrors the existing application_status_change_trigger (which fires on UPDATE only).
-- Adds a synthetic application_started row to application_audit_logs whenever a new
-- application row appears (draft, admin-created, or any future code path).

-- Extend the action CHECK constraint to allow 'application_started'.
ALTER TABLE application_audit_logs
  DROP CONSTRAINT application_audit_logs_action_check;

ALTER TABLE application_audit_logs
  ADD CONSTRAINT application_audit_logs_action_check CHECK (
    action = ANY (ARRAY[
      'status_changed',
      'note_added',
      'message_sent',
      'message_received',
      'approved',
      'rejected',
      'interview_invite_sent',
      'interviewer_assigned',
      'interviewer_changed',
      'interviewer_unassigned',
      'interview_scheduled',
      'waitlisted',
      'interview_completed',
      'red_flag_added',
      'application_started'
    ])
  );

CREATE OR REPLACE FUNCTION log_application_started()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO application_audit_logs (
    application_id,
    actor_user_id,
    action,
    details
  ) VALUES (
    NEW.id,
    NEW.user_id,
    'application_started',
    jsonb_build_object('year', NEW.year)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER application_create_trigger
  AFTER INSERT ON applications
  FOR EACH ROW
  EXECUTE FUNCTION log_application_started();

-- Backfill: synthesize application_started rows for every existing application,
-- stamping created_at from applications.created_at so the activity feed threads
-- historic drafts at their original moment. Idempotent via NOT EXISTS.
INSERT INTO application_audit_logs (
  application_id,
  actor_user_id,
  action,
  details,
  created_at
)
SELECT
  a.id,
  a.user_id,
  'application_started',
  jsonb_build_object('year', a.year, 'backfilled', true),
  a.created_at
FROM applications a
WHERE NOT EXISTS (
  SELECT 1
  FROM application_audit_logs aal
  WHERE aal.application_id = a.id
    AND aal.action = 'application_started'
);
