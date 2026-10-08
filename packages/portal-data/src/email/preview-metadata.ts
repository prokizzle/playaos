/**
 * Metadata for email template preview (list only).
 * Kept separate so the admin page doesn't pull in all template components.
 */

export const EMAIL_PREVIEW_METADATA = [
  {
    id: "application_received",
    name: "Application Received",
    description: "Sent immediately after an application is submitted",
    category: "Application",
  },
  {
    id: "application_message",
    name: "Application Message",
    description: "Custom message sent to an applicant",
    category: "Application",
  },
  {
    id: "first_time_burner",
    name: "Applicant is a First Time Burner",
    description: "Follow-up to first-time burners about preparation plans",
    category: "Application",
  },
  {
    id: "application_status_invite",
    name: "Vibe Check Invite",
    description: "Invitation to schedule a vibe check video call",
    category: "Application",
  },
  {
    id: "application_status_invite_manual",
    name: "Vibe Check Invite (Manual Scheduling)",
    description: "Asks applicant to reply with availability",
    category: "Application",
  },
  {
    id: "application_status_approved",
    name: "Application Approved",
    description: "Welcome email with onboarding steps",
    category: "Application",
  },
  {
    id: "application_status_waitlisted",
    name: "Application Waitlisted",
    description: "On the waitlist, will contact if spot opens",
    category: "Application",
  },
  {
    id: "application_status_rejected",
    name: "Application Rejected",
    description: "Unable to offer a spot this year",
    category: "Application",
  },
  {
    id: "interviewer_assigned",
    name: "Interviewer Assigned",
    description: "Notification to interviewer about new assignment",
    category: "Vibe Check",
  },
  {
    id: "interview_confirmation_candidate",
    name: "Vibe Check Confirmation (Candidate)",
    description: "Confirms scheduled vibe check for applicant",
    category: "Vibe Check",
  },
  {
    id: "interview_confirmation_interviewer",
    name: "Vibe Check Confirmation (Interviewer)",
    description: "Confirms scheduled vibe check for interviewer",
    category: "Vibe Check",
  },
  {
    id: "interview_cancellation_candidate",
    name: "Vibe Check Cancelled (Candidate)",
    description: "Vibe check cancellation notice for applicant",
    category: "Vibe Check",
  },
  {
    id: "interview_cancellation_interviewer",
    name: "Vibe Check Cancelled (Interviewer)",
    description: "Vibe check cancellation notice for interviewer",
    category: "Vibe Check",
  },
  {
    id: "interview_reply_forward",
    name: "Vibe Check Reply Forward",
    description: "Forwards applicant reply to membership team",
    category: "Vibe Check",
  },
  {
    id: "payment_reminder",
    name: "Payment Reminder",
    description: "Reminder about outstanding dues",
    category: "Payment",
  },
  {
    id: "payment_confirmation_partial",
    name: "Payment Confirmation (Partial)",
    description: "Confirms payment with remaining balance",
    category: "Payment",
  },
  {
    id: "payment_confirmation_full",
    name: "Payment Confirmation (Full)",
    description: "Confirms full payment and roster placement",
    category: "Payment",
  },
  {
    id: "shift_assignment_notification",
    name: "Shift Assignment",
    description: "Notifies member of their shift assignments",
    category: "Shift",
  },
  {
    id: "shift_reminder",
    name: "Shift Reminder",
    description: "Reminder about upcoming shift tomorrow",
    category: "Shift",
  },
  {
    id: "document_reminder_initial",
    name: "Document Reminder (Initial)",
    description: "First reminder to sign required document",
    category: "Document",
  },
  {
    id: "document_reminder_overdue",
    name: "Document Reminder (Overdue)",
    description: "Urgent reminder for overdue document",
    category: "Document",
  },
  {
    id: "kitchen_briefing",
    name: "Kitchen Briefing",
    description: "AI-generated daily kitchen prep briefing",
    category: "Operations",
  },
  {
    id: "broadcast",
    name: "Broadcast Message",
    description: "Custom announcement to camp members",
    category: "Communication",
  },
  {
    id: "onboarding_reminder",
    name: "Onboarding Reminder",
    description: "Friendly nudge about incomplete onboarding items",
    category: "Onboarding",
  },
  {
    id: "travel_date_nudge",
    name: "Travel Date Nudge",
    description: "Asks member to confirm unsure arrival/departure dates",
    category: "Logistics",
  },
  {
    id: "bulk_import_welcome",
    name: "Bulk Import Welcome",
    description: "Welcome email sent when inviting members to the new portal",
    category: "Communication",
  },
  {
    id: "donation_thanks",
    name: "Donation Thanks",
    description: "Thank-you email for donation-only payments",
    category: "Payment",
  },
  {
    id: "member_change_notification",
    name: "Member Change Notification",
    description: "Admin notification when a member updates logistics (shelter, dates, etc.)",
    category: "Logistics",
  },
  {
    id: "new_applicant_notification",
    name: "New Applicant Notification",
    description: "Admin notification when a new application is submitted",
    category: "Application",
  },
  {
    id: "chat_group_invitation",
    name: "Chat Group Invitation",
    description: "Invitation to join a camp chat group",
    category: "Communication",
  },
] as const;

export type EmailPreviewId = (typeof EMAIL_PREVIEW_METADATA)[number]["id"];
