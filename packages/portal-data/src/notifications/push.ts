import { db } from "@playa-os/db/client";
import { notificationLog, organizations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { isQueueEnabled } from "@playa-os/portal-infra/queue/config";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { PushQueuePayload } from "@playa-os/portal-infra/queue/types";
import { and, asc, eq, sql } from "drizzle-orm";

import type { NotificationCategory } from "../contracts/notifications";
import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";
import { sendOneSignalNotification } from "./onesignal";

/**
 * @deprecated Tenant-unsafe — returns the first org found. Kept only as a
 * fallback so legacy callers don't silently drop audit log entries while they
 * migrate. New callers MUST pass `orgId` in `SendPushOptions`.
 */
async function getDefaultOrgId(): Promise<string> {
  logError(new Error("sendPush invoked without orgId — falling back to first organization"), {
    action: "sendPush.getDefaultOrgId",
  });
  const org = await db.query.organizations.findFirst({
    orderBy: [sql`${organizations.createdAt} asc nulls last`, asc(organizations.id)],
  });
  if (!org) throw new Error("No organization found");
  return org.id;
}

/** No-op catch handler for fire-and-forget push calls. Import as: `.catch(pushNoop)` */
export function pushNoop() {
  // Intentionally empty — sendPush handles its own errors internally
}

interface SendPushOptions {
  /** Target specific users by their profile ID */
  userIds?: string[];
  /** Target all users with this role (e.g. "admin"). REQUIRES `orgId`. */
  role?: string;
  /** Target OneSignal segments */
  segments?: string[];
  /**
   * Tenant org ID. REQUIRED when `role` targeting is used. Also used to scope
   * audit-log inserts to the correct tenant — pass it whenever known.
   */
  orgId?: string;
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
  const { userIds, role, segments, orgId, title, body, category, data } = options;

  // Queue path: enqueue push payload
  if (isQueueEnabled("push")) {
    try {
      // Resolve role-based targeting before enqueuing (consumer has no DB access)
      let resolvedUserIds = userIds;
      if (role && !userIds?.length) {
        if (!orgId) {
          logError(new Error("sendPush requires orgId when targeting by role"), {
            action: "sendPush.queue",
            extra: { role, category },
          });
          return;
        }
        const roleProfiles = await db.query.profiles.findMany({
          where: and(eq(profiles.role, role), eq(profiles.orgId, orgId)),
          columns: { id: true },
        });
        resolvedUserIds = roleProfiles.map((p) => p.id);
        if (resolvedUserIds.length === 0) return; // No recipients
      }
      const payload: PushQueuePayload = {
        type: "push",
        userIds: resolvedUserIds,
        segments,
        title,
        body,
        category,
        data,
        retryCount: 0,
      };
      await enqueue("push", payload);
      // Log that the notification was queued (audit trail)
      try {
        const auditOrgId = orgId ?? (await getDefaultOrgId());
        await db.insert(notificationLog).values({
          userIds: resolvedUserIds ?? [],
          category,
          title,
          body,
          data: data ?? {},
          status: "queued",
          orgId: auditOrgId,
        });
      } catch {
        // Non-critical — enqueue already succeeded
      }
      return; // Fire-and-forget — consumer handles delivery and logging
    } catch (error) {
      logError(error, { action: "sendPush.enqueue", extra: { category } });
      // Fall through to direct send on enqueue failure
    }
  }

  try {
    const result = await sendOneSignalNotification({
      userIds,
      role,
      segments,
      orgId,
      title,
      body,
      category,
      data,
    });

    // Log to notification_log for audit/debugging
    try {
      const auditOrgId = orgId ?? (await getDefaultOrgId());
      await db.insert(notificationLog).values({
        userIds: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: result.success ? "sent" : "failed",
        sentAt: result.success ? new Date().toISOString() : null,
        error: result.success ? null : (result.error ?? "Unknown error"),
        orgId: auditOrgId,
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
        orgId,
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
      const auditOrgId = orgId ?? (await getDefaultOrgId());
      await db.insert(notificationLog).values({
        userIds: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
        orgId: auditOrgId,
      });
    } catch {
      // Truly silenced — logging already happened above
    }
  }
}
