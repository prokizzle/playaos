import { and, eq, inArray } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError, logInfo } from "@/lib/errors/logger";
import { sendPush } from "@/lib/notifications/push";

interface NotifyAdminsOptions {
  memberName: string;
  memberId: string;
  changeType: string;
  changeDetails: string[];
}

/**
 * Notify admins who have opted into logistics notifications (push only).
 * Email notifications are handled by a third-party service.
 */
export function notifyAdminsOfMemberChange({
  memberName,
  memberId: _memberId,
  changeType,
  changeDetails: _changeDetails,
}: NotifyAdminsOptions) {
  (async () => {
    const orgId = await getDefaultOrgId();

    const admins = await db.query.profiles.findMany({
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
      title: "Member Update",
      body: `${memberName} updated their ${changeType.toLowerCase()}`,
      category: "member_logistics_notification",
    });
  })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange" }));
}
