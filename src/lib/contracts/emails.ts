/**
 * Email contract
 *
 * Central list of email types used for sending and logging. Ensures consistency
 * between sendEmail() calls, email_logs.email_type, and audit/analytics.
 *
 * Use EmailType for type safety; use isEmailType() to validate at runtime when needed.
 */

import { requires } from "./index";

// ---------------------------------------------------------------------------
// Email types (must match values stored in email_logs.email_type)
// ---------------------------------------------------------------------------

/** All valid email type identifiers */
export const EMAIL_TYPES = [
  "application_received",
  "application_message",
  "application_approved",
  "application_rejected",
  "application_waitlisted",
  "interview_invite",
  "interviewer_assigned",
  "interview_confirmation",
  "interview_notification",
  "interview_cancellation",
  "interview_cancellation_notification",
  "interview_reply_forward",
  "chat_group_invitation",
  "payment_confirmation",
  "payment_reminder",
  "payment_nudge",
  "donation_thanks",
  "shift_reminder",
  "shift_assignment_notification",
  "document_reminder",
  "kitchen_briefing",
  "broadcast",
  "onboarding_reminder",
  "new_applicant_notification",
  "member_logistics_notification",
  "bulk_import_welcome",
  "travel_date_nudge",
  "meeting_invitation",
] as const;

export type EmailType = (typeof EMAIL_TYPES)[number];

// ---------------------------------------------------------------------------
// Default from address (fallback when env not set; client reads env at runtime)
// ---------------------------------------------------------------------------

export const DEFAULT_EMAIL_FROM = "noreply@wafflecamp.com";
export const DEFAULT_EMAIL_FROM_NAME = "Waffles & House";

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Check if a string is a valid EmailType.
 */
export function isEmailType(value: string): value is EmailType {
  return (EMAIL_TYPES as readonly string[]).includes(value);
}

/**
 * Assert that a string is a valid EmailType. Throws ContractError if not.
 */
export function requireEmailType(value: string, name = "emailType"): asserts value is EmailType {
  requires(isEmailType(value), `${name} must be one of [${EMAIL_TYPES.join(", ")}], got: ${value}`);
}

// ---------------------------------------------------------------------------
// Categories (optional, for analytics or filtering)
// ---------------------------------------------------------------------------

/** Application workflow emails */
export const APPLICATION_EMAIL_TYPES: EmailType[] = [
  "application_received",
  "application_message",
  "application_approved",
  "application_rejected",
  "application_waitlisted",
  "interview_invite",
  "interviewer_assigned",
  "interview_confirmation",
  "interview_notification",
  "interview_cancellation",
  "interview_cancellation_notification",
  "interview_reply_forward",
  "new_applicant_notification",
];

/** Payment / dues emails */
export const PAYMENT_EMAIL_TYPES: EmailType[] = [
  "payment_confirmation",
  "payment_reminder",
  "payment_nudge",
  "donation_thanks",
];

/** Shift / ops emails */
export const SHIFT_EMAIL_TYPES: EmailType[] = ["shift_reminder", "shift_assignment_notification"];

/** Onboarding emails */
export const ONBOARDING_EMAIL_TYPES: EmailType[] = ["onboarding_reminder"];

/** Logistics / member-change admin emails */
export const LOGISTICS_EMAIL_TYPES: EmailType[] = [
  "member_logistics_notification",
  "travel_date_nudge",
  "meeting_invitation",
];

/** Bulk operations emails */
export const BULK_EMAIL_TYPES: EmailType[] = ["bulk_import_welcome"];
