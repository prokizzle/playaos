import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import type { AdminNotificationPayload } from "@playa-os/queue";
import { enqueue, isQueueEnabled } from "@playa-os/queue";
import { and, eq, inArray } from "drizzle-orm";

import { sendPush } from "./push";

interface NotifyAdminsOptions {
  memberName: string;
  memberId: string;
  changeType: string;
  changeDetails: string[];
  /** Tenant org ID — required so admin lookup and push delivery stay tenant-scoped. */
  orgId: string;
}

/**
 * Notify admins who have opted into logistics notifications (push only).
 * Email notifications are handled by a third-party service.
 */
export function notifyAdminsOfMemberChange({
  memberName,
  memberId,
  changeType,
  changeDetails,
  orgId,
}: NotifyAdminsOptions) {
  // Queue path: enqueue admin notification
  if (isQueueEnabled("admin_notification")) {
    const payload: AdminNotificationPayload = {
      type: "admin_notification",
      memberName,
      memberId,
      changeType,
      changeDetails,
      orgId,
      retryCount: 0,
    };
    enqueue("admin_notification", payload).catch((err) =>
      logError(err, { action: "notifyAdminsOfMemberChange.enqueue" }),
    );
    return;
  }

  (async () => {
    const admins = await dbAdmin.query.profiles.findMany({
      columns: { id: true, adminNotificationPrefs: true },
      where: and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])),
    });

    const optedInAdmins = admins.filter((a) => {
      const prefs = a.adminNotificationPrefs as Record<string, boolean> | null;
      return prefs?.logistics === true;
    });

    if (optedInAdmins.length === 0) {
      logInfo("No admins opted into logistics notifications", { action: "notifyAdminsOfMemberChange" });
      return;
    }

    const adminIds = optedInAdmins.map((a) => a.id);
    await sendPush({
      userIds: adminIds,
      orgId,
      title: "Member Update",
      body: `${memberName} updated their ${changeType.toLowerCase()}`,
      category: "member_logistics_notification",
    });
  })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange" }));
}
