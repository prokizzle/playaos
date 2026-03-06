import { getDefaultOrgId } from "@/lib/auth/clerk";
import type { NotificationCategory } from "@/lib/contracts/notifications";
import { db } from "@/lib/drizzle";
import { notificationLog } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";
import { sendOneSignalNotification } from "./onesignal";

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
 * Send a push notification via OneSignal.
 * All push is delivered through OneSignal (mobile app uses OneSignal SDK and login(userId)).
 *
 * Fire-and-forget: never throws, catches all errors internally,
 * and logs the attempt to the notification_log table.
 */
export async function sendPush(options: SendPushOptions): Promise<void> {
  const { userIds, role, segments, title, body, category, data } = options;

  try {
    const result = await sendOneSignalNotification({
      userIds,
      role,
      segments,
      title,
      body,
      category,
      data,
    });

    // Log to notification_log for audit/debugging
    try {
      const orgId = await getDefaultOrgId();
      await db.insert(notificationLog).values({
        userIds: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: result.success ? "sent" : "failed",
        sentAt: result.success ? new Date().toISOString() : null,
        error: result.success ? null : (result.error ?? "Unknown error"),
        orgId,
      });
    } catch {
      // Non-critical — notification was already sent
    }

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
      const orgId = await getDefaultOrgId();
      await db.insert(notificationLog).values({
        userIds: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
        orgId,
      });
    } catch {
      // Truly silenced — logging already happened above
    }
  }
}
