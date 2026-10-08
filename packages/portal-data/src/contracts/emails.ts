/**
 * Email contract
 *
 * Central list of email types used for sending and logging. Ensures consistency
 * between sendEmail() calls, email_logs.email_type, and audit/analytics.
 *
 * EMAIL_TYPES includes all known types (including legacy / third-party) so existing
 * email_logs rows and analytics remain valid. Only types in TRANSACTIONAL_EMAIL_TYPES
 * are sent by this app (Resend); reminders, broadcasts, and bulk are handled elsewhere.
 *
 * Use EmailType for type safety; use isEmailType() to validate at runtime when needed.
 */

import { getCampBranding } from "../config/camp";
import { requires } from "./index";

// ---------------------------------------------------------------------------
// Email types (must match values stored in email_logs.email_type)
// ---------------------------------------------------------------------------

/** All valid email type identifiers (includes legacy / third-party for backward compatibility) */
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
  "shelter_join_request",
  "shelter_payer_request",
  "announcement",
  "chat_group_invitation",
  "support_request",
  "application_status_notification",
] as const;

export type EmailType = (typeof EMAIL_TYPES)[number];

const EMAIL_TYPE_SET = new Set<string>(EMAIL_TYPES);

/**
 * Email types still sent by this app (Resend). Reminders, broadcasts, bulk,
 * and application messages are handled by a third-party service.
 */
export const TRANSACTIONAL_EMAIL_TYPES: EmailType[] = [
  "application_received",
  "application_approved",
  "application_rejected",
  "application_waitlisted",
  "interview_invite",
  "interview_confirmation",
  "interview_notification",
  "interview_cancellation",
  "interview_cancellation_notification",
  "interview_reply_forward",
  "payment_confirmation",
  "donation_thanks",
  "shelter_join_request",
  "shelter_payer_request",
  "announcement",
  "chat_group_invitation",
  "support_request",
  "application_status_notification",
];

// ---------------------------------------------------------------------------
// Default from address: use getDefaultEmailFrom() so camp config (env) is used.
// ---------------------------------------------------------------------------

export function getDefaultEmailFrom(): string {
  return getCampBranding().emailFrom;
}

export function getDefaultEmailFromName(): string {
  return getCampBranding().emailFromName;
}

/** @deprecated Use getDefaultEmailFrom() so env is respected */
export const DEFAULT_EMAIL_FROM = "noreply@example.com";

/** @deprecated Use getDefaultEmailFromName() so env is respected */
export const DEFAULT_EMAIL_FROM_NAME = "Camp";

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Check if a string is a valid EmailType.
 */
export function isEmailType(value: string): value is EmailType {
  return EMAIL_TYPE_SET.has(value);
}

/**
 * Assert that a string is a valid EmailType. Throws ContractError if not.
 */
export function requireEmailType(value: string, name = "emailType"): asserts value is EmailType {
  requires(isEmailType(value), `${name} must be one of [${EMAIL_TYPES.join(", ")}], got: ${value}`);
}

// ---------------------------------------------------------------------------
// Categories (optional, for analytics or filtering; include legacy types)
// ---------------------------------------------------------------------------

/** Application workflow emails (some sent by app, some by third party) */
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

/** Payment / dues emails (reminders/nudges handled by third party) */
export const PAYMENT_EMAIL_TYPES: EmailType[] = [
  "payment_confirmation",
  "payment_reminder",
  "payment_nudge",
  "donation_thanks",
];

/** Shift / ops emails (reminders/notifications handled by third party) */
export const SHIFT_EMAIL_TYPES: EmailType[] = ["shift_reminder", "shift_assignment_notification"];

/** Onboarding emails (reminders handled by third party) */
export const ONBOARDING_EMAIL_TYPES: EmailType[] = ["onboarding_reminder"];

/** Logistics / member-change admin emails (handled by third party) */
export const LOGISTICS_EMAIL_TYPES: EmailType[] = [
  "member_logistics_notification",
  "travel_date_nudge",
  "meeting_invitation",
];

/** Bulk operations emails (handled by third party) */
export const BULK_EMAIL_TYPES: EmailType[] = ["bulk_import_welcome"];
