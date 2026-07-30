/**
 * Push notification contract
 *
 * Central list of notification categories used for push notifications.
 * Mirrors the email contract in emails.ts. Ensures consistency between
 * sendPush() calls, notification_log.category, and analytics.
 */

import { requires } from "./index";

// ---------------------------------------------------------------------------
// Notification categories (must match values stored in notification_log.category)
// ---------------------------------------------------------------------------

export const NOTIFICATION_CATEGORIES = [
  "application_received",
  "application_approved",
  "application_rejected",
  "application_waitlisted",
  "interview_invite",
  "interview_confirmation",
  "interview_cancellation",
  "interviewer_assigned",
  "interview_notification",
  "interview_cancellation_notification",
  "new_applicant_notification",
  "payment_confirmation",
  "payment_reminder",
  "payment_nudge",
  "shift_reminder",
  "shift_assignment_notification",
  "document_reminder",
  "onboarding_reminder",
  "member_logistics_notification",
  "admin_broadcast",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/**
 * Human-readable category labels for the member notification inbox (PLA-984).
 *
 * `Record<NotificationCategory, string>` is deliberate: adding a category above without a
 * label here is a compile error, which is how PLA-980 stopped the same drift for application
 * audit actions. Render from this map rather than hardcoding label strings at the call site.
 */
export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  application_received: "Application received",
  application_approved: "Application approved",
  application_rejected: "Application decision",
  application_waitlisted: "Application waitlisted",
  interview_invite: "Interview invitation",
  interview_confirmation: "Interview confirmed",
  interview_cancellation: "Interview cancelled",
  interviewer_assigned: "Interviewer assigned",
  interview_notification: "Interview",
  interview_cancellation_notification: "Interview cancelled",
  new_applicant_notification: "New applicant",
  payment_confirmation: "Payment received",
  payment_reminder: "Payment reminder",
  payment_nudge: "Payment reminder",
  shift_reminder: "Shift reminder",
  shift_assignment_notification: "Shift assignment",
  document_reminder: "Document reminder",
  onboarding_reminder: "Onboarding reminder",
  member_logistics_notification: "Camp logistics",
  admin_broadcast: "Camp announcement",
};

/**
 * Label for a category string read back from the database.
 *
 * `notification_log.category` is a plain `text` column with no CHECK constraint, so a row
 * written before a category was renamed — or by a path that bypassed the contract — can hold
 * a value not in the union. The inbox must still render that row rather than crash or show a
 * blank line, so fall back to the raw value.
 */
export function notificationCategoryLabel(category: string): string {
  return isNotificationCategory(category) ? NOTIFICATION_CATEGORY_LABELS[category] : category;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function isNotificationCategory(value: string): value is NotificationCategory {
  return (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

export function requireNotificationCategory(value: string, name = "category"): asserts value is NotificationCategory {
  requires(
    isNotificationCategory(value),
    `${name} must be one of [${NOTIFICATION_CATEGORIES.join(", ")}], got: ${value}`,
  );
}
