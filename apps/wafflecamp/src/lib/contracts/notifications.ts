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
  "chat_group_invitation",
  "admin_broadcast",
  "logistics_undecided",
  "photo_avatar",
  "photo_fullsize",
  "attendance_nudge",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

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
