import { dbAdmin } from "@playa-os/db/client";
import { notificationLog, organizations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, sql } from "drizzle-orm";

import type { NotificationCategory } from "../contracts/notifications";
import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";

/**
 * @deprecated Tenant-unsafe — returns the first org found. Kept only as a
 * fallback so legacy callers don't silently drop audit log entries while they
 * migrate. New callers MUST pass `orgId` in `SendPushOptions`.
 */
async function getDefaultOrgId(): Promise<string> {
  logError(new Error("sendPush invoked without orgId — falling back to first organization"), {
    action: "sendPush.getDefaultOrgId",
  });
  const org = await dbAdmin.query.organizations.findFirst({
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
  /** Deep link data payload */
  data?: Record<string, string>;
}

/**
 * Deliver a notification in-app (PLA-532: OneSignal removed).
 *
 * Records the notification to `notification_log` (audit trail) and broadcasts an in-app
 * realtime toast to online users via {@link broadcastNotification}. There is no longer an
 * offline/device push channel — backgrounded clients see the notification next time they
 * load the portal. Fire-and-forget: never throws, catches all errors internally.
 */
export async function sendPush(options: SendPushOptions): Promise<void> {
  const { userIds, role, orgId, title, body, category, data } = options;

  try {
    // Resolve role-based targeting to concrete user ids for the audit log.
    let resolvedUserIds = userIds;
    if (role && !userIds?.length) {
      if (!orgId) {
        logError(new Error("sendPush requires orgId when targeting by role"), {
          action: "sendPush",
          extra: { role, category },
        });
        return;
      }
      const roleProfiles = await dbAdmin.query.profiles.findMany({
        where: and(eq(profiles.role, role), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      resolvedUserIds = roleProfiles.map((p) => p.id);
      if (resolvedUserIds.length === 0) return; // No recipients
    }

    // Audit log — the trail callers rely on. Best-effort.
    try {
      const auditOrgId = orgId ?? (await getDefaultOrgId());
      await dbAdmin.insert(notificationLog).values({
        userIds: resolvedUserIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: "sent",
        sentAt: new Date().toISOString(),
        orgId: auditOrgId,
      });
    } catch {
      // Non-critical — the in-app broadcast below is the user-facing delivery.
    }

    // In-app realtime toast for online users (fire-and-forget).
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
        // Non-critical — audit log already recorded the notification.
      });
    }
  } catch (err) {
    logError(err, { action: "sendPush", extra: { category, userIds, role } });
  }
}
