-- PLA-980: widen application_audit_logs_action_check to every action the code writes.
--
-- The constraint permitted 7 values; the code writes 12. The 5 it rejected —
-- waitlisted, red_flag_added, interviewer_assigned, interview_completed,
-- interview_scheduled_manually — are inserted INSIDE the same transaction as the state
-- change they record (e.g. apps/portal/src/app/admin/applications/actions.ts:699-706), so
-- a CHECK violation aborted the whole transaction. Those five admin actions failed
-- outright in production rather than merely losing an audit row.
--
-- It never surfaced because the failure erases its own evidence: the rollback is clean, so
-- there is no orphaned row to notice, and the admin sees a generic error from
-- withErrorHandling. Production corroborates it — 0 waitlisted applications of 7 total,
-- and `approved` is the only action value ever written.
--
-- The list is now derived from APPLICATION_AUDIT_ACTIONS
-- (packages/portal-data/src/contracts/application-audit-actions.ts), which is the single
-- source of truth. application-audit-actions.constraint.test.ts fails when this constraint
-- and that const disagree, so the next added action cannot drift the same way.
set lock_timeout = '2s';
set statement_timeout = '20s';

ALTER TABLE public.application_audit_logs
  DROP CONSTRAINT IF EXISTS application_audit_logs_action_check;

-- Squawk prefers NOT VALID + VALIDATE CONSTRAINT to avoid a blocking scan. That is the
-- right pattern on a large table; here it is ceremony. This constraint is a WIDENING (the
-- new set is a strict superset of the old, so no existing row can violate it) and
-- application_audit_logs holds 1 row / verified in production — the scan is instantaneous.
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
    'red_flag_added'::text
  ]));
