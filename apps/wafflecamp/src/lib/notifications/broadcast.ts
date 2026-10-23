import { logError, logWarning } from "@/lib/errors/logger";
import { getSupabasePublishableKey, getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/supabase/env";

/**
 * Categories whose push notifications should also trigger an in-app
 * toast for all online admins via Supabase Realtime Broadcast.
 */
const ADMIN_BROADCAST_CATEGORIES = new Set<string>([
  "application_received",
  "new_applicant_notification",
  "member_logistics_notification",
  "interviewer_assigned",
  "interview_notification",
  "interview_cancellation_notification",
  "admin_broadcast",
  "payment_confirmation",
]);
const MAX_LOGGED_RESPONSE_BODY_LENGTH = 200;
const BROADCAST_TIMEOUT_MS = 5000;

/**
 * An aborted fetch rejects with a `DOMException`, which is not guaranteed to
 * extend `Error` in every runtime — so match on the name alone, as
 * `global-error-handlers.tsx` does.
 */
function isAbortError(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { name?: unknown }).name === "AbortError";
}

/** Derive which role channel should receive the in-app toast. */
export function getBroadcastRole(category: string, explicitRole?: string): "admin" | "member" | null {
  if (explicitRole === "admin") return "admin";
  if (explicitRole === "member") return "member";
  if (ADMIN_BROADCAST_CATEGORIES.has(category)) return "admin";
  return null;
}

/** Default page links per notification category. */
const CATEGORY_LINKS: Record<string, string> = {
  application_received: "/admin/applications",
  new_applicant_notification: "/admin/applications",
  member_logistics_notification: "/admin/members",
  interviewer_assigned: "/admin/applications",
  interview_notification: "/admin/applications",
  interview_cancellation_notification: "/admin/applications",
  payment_confirmation: "/admin/payments",
  admin_broadcast: "/admin/dashboard",
};

export function getLinkForCategory(category: string): string | undefined {
  return CATEGORY_LINKS[category];
}

interface BroadcastOptions {
  role: "admin" | "member";
  title: string;
  body: string;
  category: string;
  link?: string;
}

/**
 * Send an in-app notification via Supabase Realtime Broadcast REST API.
 *
 * Fire-and-forget: never throws. Failures are non-critical since
 * Expo push still delivers the notification to offline users.
 */
export async function broadcastNotification(options: BroadcastOptions): Promise<void> {
  try {
    const supabaseUrl = getSupabaseUrl();
    const anonKey = getSupabasePublishableKey();
    const serviceKey = getSupabaseServiceRoleKey();

    if (!supabaseUrl || !anonKey || !serviceKey) return;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), BROADCAST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: anonKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          messages: [
            {
              topic: `realtime:notifications:${options.role}`,
              event: "notify",
              payload: {
                title: options.title,
                body: options.body,
                category: options.category,
                link: options.link,
              },
            },
          ],
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "(unreadable)");
      logError(new Error(`broadcastNotification HTTP ${response.status}`), {
        action: "broadcastNotification",
        extra: {
          role: options.role,
          category: options.category,
          status: response.status,
          body: text.slice(0, MAX_LOGGED_RESPONSE_BODY_LENGTH),
        },
      });
    }
  } catch (err) {
    const ctx = { action: "broadcastNotification", extra: { role: options.role, category: options.category } };
    // A timed-out toast is expected background noise, not a defect: the push
    // notification has already been delivered by the time we broadcast.
    if (isAbortError(err)) {
      logWarning(`broadcastNotification timed out after ${BROADCAST_TIMEOUT_MS}ms`, ctx);
      return;
    }
    logError(err, ctx);
  }
}
