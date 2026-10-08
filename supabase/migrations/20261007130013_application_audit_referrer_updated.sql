-- Widen application_audit_logs_action_check with 'referrer_updated'.
--
-- The application workflow's referrer operation previously fell through to the default
-- 'status_changed' action, so a referrer change appeared in the activity feed as a status
-- change. It now records its own action. APPLICATION_AUDIT_ACTIONS
-- (packages/portal-data/src/contracts/application-audit-actions.ts) stays the single source
-- of truth; application-audit-actions.constraint.test.ts compares it with this constraint.
set lock_timeout = '2s';
set statement_timeout = '20s';

ALTER TABLE public.application_audit_logs
  DROP CONSTRAINT IF EXISTS application_audit_logs_action_check;

-- A strict widening of the previous set, so no existing row can violate it, and the table
-- is tiny (see 20260729180000) — NOT VALID + VALIDATE would be ceremony here.
ALTER TABLE public.application_audit_logs
  -- squawk-ignore constraint-missing-not-valid
  ADD CONSTRAINT application_audit_logs_action_check
  CHECK (action = ANY (ARRAY[
    'status_changed'::text,
    'note_added'::text,
    'message_sent'::text,
    'message_received'::text,
    'approved'::text,
    'rejected'::text,
    'waitlisted'::text,
    'interview_invite_sent'::text,
    'interview_scheduled_manually'::text,
    'interview_completed'::text,
    'interviewer_assigned'::text,
    'red_flag_added'::text,
    'referrer_updated'::text
  ]));
