import type { NotificationCategory } from "@/lib/contracts/notifications";
import { logError, logInfo } from "@/lib/errors/logger";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/supabase/env";
import { createServiceClient } from "@/lib/supabase/server";

import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";

/** No-op catch handler for fire-and-forget push calls. Import as: `.catch(pushNoop)` */
export function pushNoop() {
  // Intentionally empty — sendPush handles its own errors internally
}

interface SendPushOptions {
  /** Target specific users by their profile ID */
  userIds?: string[];
  /** Target all users with this role (e.g. "admin") */
  role?: string;
  /** Target OneSignal segments */
  segments?: string[];
  /** Notification title */
  title: string;
  /** Notification body text */
  body: string;
  /** Notification category for logging/analytics */
  category: NotificationCategory;
  /** Deep link data payload for mobile apps */
  data?: Record<string, string>;
}

/**
 * Send a push notification via the OneSignal Edge Function.
 * All push is delivered through OneSignal (mobile app uses OneSignal SDK and login(userId)).
 *
 * Fire-and-forget: never throws, catches all errors internally,
 * and logs the attempt to the notification_log table.
 */
export async function sendPush(options: SendPushOptions): Promise<void> {
  const { userIds, role, segments, title, body, category, data } = options;

  try {
    const supabaseUrl = getSupabaseUrl();
    const supabaseServiceKey = getSupabaseServiceRoleKey();

    if (!supabaseUrl || !supabaseServiceKey) {
      logInfo("Push skipped: missing Supabase env vars", {
        action: "sendPush",
        extra: { category },
      });
      return;
    }

    const response = await fetch(`${supabaseUrl}/functions/v1/send-onesignal-notification`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseServiceKey}`,
      },
      body: JSON.stringify({
        user_ids: userIds,
        role,
        segments,
        title,
        body,
        category,
        data,
      }),
    });

    const result = await response.json();

    // Log to notification_log for audit/debugging
    const serviceClient = createServiceClient();
    await serviceClient.from("notification_log").insert({
      user_ids: userIds ?? [],
      category,
      title,
      body,
      data: data ?? {},
      status: result.success ? "sent" : "failed",
      sent_at: result.success ? new Date().toISOString() : null,
      error: result.success ? null : (result.error ?? "Unknown error"),
    });

    if (!result.success) {
      logError(new Error(result.error ?? "Push notification failed"), {
        action: "sendPush",
        extra: { category, userIds, role, segments },
      });
    }

    // Also broadcast in-app toast for online users (fire-and-forget)
    const broadcastRole = getBroadcastRole(category, role);
    if (broadcastRole) {
      broadcastNotification({
        role: broadcastRole,
        title,
        body,
        category,
        link: data?.link ?? getLinkForCategory(category),
      }).catch(() => {
        // Non-critical — push notification already delivered
      });
    }
  } catch (err) {
    logError(err, {
      action: "sendPush",
      extra: { category, userIds, role, segments },
    });

    // Best-effort log even on fetch failure
    try {
      const serviceClient = createServiceClient();
      await serviceClient.from("notification_log").insert({
        user_ids: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
      });
    } catch {
      // Truly silenced — logging already happened above
    }
  }
}
