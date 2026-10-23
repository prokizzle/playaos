/**
 * Maps Resend webhook events onto email_logs updates.
 *
 * Kept separate from the webhook route so the transition table is testable on
 * its own and stays the single place the delivery vocabulary is defined:
 *
 *   queued → sent → delivered
 *                 ↘ bounced | complained
 *
 * `opened` and `clicked` are timestamps, not states — an opened email is still
 * delivered, so they never touch `status`.
 */

import type { Database } from "@/types/database";

type EmailLogUpdate = Database["public"]["Tables"]["email_logs"]["Update"];

/**
 * Events that move an email_logs row.
 *
 * Deliberately excludes `email.sent`: the drain already sets `sent` the moment
 * Resend accepts the message, and webhook delivery is not ordered — a late
 * `email.sent` arriving after `email.delivered` would walk the row backwards.
 */
export const RESEND_TRACKED_EVENTS = [
  "email.delivered",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
] as const;

export type TrackedResendEvent = (typeof RESEND_TRACKED_EVENTS)[number];

export function isTrackedResendEvent(eventType: string): eventType is TrackedResendEvent {
  return RESEND_TRACKED_EVENTS.includes(eventType as TrackedResendEvent);
}

interface BounceDetail {
  readonly bounceType?: string;
  readonly bounceSubType?: string;
}

/**
 * Translate one Resend event into the email_logs patch it implies.
 * Returns null for events that carry no state change.
 */
export function resendEventToEmailLogUpdate(
  eventType: string,
  occurredAt: string,
  bounce?: BounceDetail,
): EmailLogUpdate | null {
  switch (eventType) {
    case "email.delivered":
      return { status: "delivered" };
    case "email.bounced":
      return { status: "bounced", error: formatBounceReason(bounce) };
    case "email.complained":
      return { status: "complained", error: "complaint" };
    case "email.opened":
      return { opened_at: occurredAt };
    case "email.clicked":
      return { clicked_at: occurredAt };
    default:
      return null;
  }
}

function formatBounceReason(bounce?: BounceDetail): string {
  const { bounceType, bounceSubType } = bounce ?? {};
  if (bounceType && bounceSubType) return `${bounceType}: ${bounceSubType}`;
  return bounceType ?? bounceSubType ?? "bounce";
}
