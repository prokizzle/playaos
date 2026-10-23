export const RETRYABLE_TEMPLATE_IDS = [
  "application_status_invite",
  "application_status_invite_manual",
  "interview_invite",
  "application_status_approved",
  "application_status_rejected",
  "application_status_waitlisted",
  "interviewer_assigned",
  "shift_assignment_notification",
  "payment_reminder",
  "application_received",
  "new_applicant_notification",
  "document_reminder",
  "document_reminder_initial",
  "document_reminder_overdue",
  "donation_thanks",
  "interview_confirmation",
  "interview_cancellation",
  "interview_reply_forward",
  "kitchen_briefing",
  "payment_confirmation",
  "broadcast",
  "bulk_import_welcome",
  "shift_reminder",
  "travel_date_nudge",
  "application_message",
  "chat_group_invitation",
  "support_request",
] as const;

export const NON_RETRYABLE_TEMPLATE_IDS = {
  application_approved: "Stored with application_status_approved when sent from the current dispatcher.",
  application_rejected: "Stored with application_status_rejected when sent from the current dispatcher.",
  application_waitlisted: "Stored with application_status_waitlisted when sent from the current dispatcher.",
  interview_notification: "Interviewer copies are stored as interview_confirmation with isInterviewerCopy variables.",
  interview_cancellation_notification:
    "Interviewer cancellation copies are stored as interview_cancellation with isInterviewerCopy variables.",
  payment_nudge: "Bulk payment nudges do not store per-recipient retry variables yet; resend from the dues workflow.",
  onboarding_reminder:
    "Onboarding reminders are recomputed from current readiness state; rerun the reminder job instead of retrying a log.",
  member_logistics_notification:
    "Ad hoc logistics nudges do not store enough variables for automatic retry; resend from the originating tool.",
  ticket_invite: "Ticket invite retry support has not been wired to the email delivery registry.",
  meeting_invitation: "Meeting invitation retry support has not been wired to the email delivery registry.",
  shelter_join_request: "Shelter join request retry support has not been wired to the email delivery registry.",
  shelter_payer_request: "Shelter payer request retry support has not been wired to the email delivery registry.",
  data_deletion_request: "Data deletion request notifications should be resent manually from support tooling.",
  attendance_nudge:
    "Attendance nudge reminders are recomputed from current attendance state; rerun the reminder job instead.",
  logistics_undecided:
    "Logistics undecided reminders are recomputed from current logistics state; rerun the reminder job instead.",
  photo_avatar:
    "Photo avatar reminders are recomputed from current profile photo state; rerun the reminder job instead.",
  photo_fullsize:
    "Photo fullsize reminders are recomputed from current profile photo state; rerun the reminder job instead.",
} as const;

export type NonRetryableTemplateId = keyof typeof NON_RETRYABLE_TEMPLATE_IDS;

/**
 * Returns the operator-facing reason an email template is not available for automatic retry.
 */
export const getNonRetryableTemplateReason = (templateId: string | null | undefined): string => {
  if (!templateId) return "Missing template ID.";
  return Object.hasOwn(NON_RETRYABLE_TEMPLATE_IDS, templateId)
    ? NON_RETRYABLE_TEMPLATE_IDS[templateId as NonRetryableTemplateId]
    : "No retry renderer is registered for this template ID.";
};
