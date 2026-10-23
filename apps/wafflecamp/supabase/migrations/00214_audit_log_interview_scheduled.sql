-- Add interview_scheduled to the audit log CHECK constraint
-- for manual interview scheduling via scheduleManualInterview action.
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
      'red_flag_added'
    ])
  );
