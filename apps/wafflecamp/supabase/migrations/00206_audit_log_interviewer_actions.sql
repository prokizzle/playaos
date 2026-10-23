-- Add interviewer assignment actions to the audit log CHECK constraint.
-- The existing constraint omitted these, so interviewer_assigned inserts
-- were silently failing.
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
      'interviewer_unassigned'
    ])
  );
