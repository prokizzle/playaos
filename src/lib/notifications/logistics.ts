import { getAppUrl } from "@/lib/app-url";
import { logError, logInfo } from "@/lib/errors/logger";
import { sendPush } from "@/lib/notifications/push";
import { createServiceClient } from "@/lib/supabase/server";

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
export function notifyAdminsOfMemberChange({ memberName, memberId, changeType, changeDetails }: NotifyAdminsOptions) {
  (async () => {
    const serviceClient = createServiceClient();

    const { data: admins, error } = await serviceClient
      .from("profiles")
      .select("id")
      .in("role", ["admin", "super_admin"])
      .contains("admin_notification_prefs", { logistics: true });

    if (error) {
      logError(error, { action: "notifyAdminsOfMemberChange", extra: { changeType } });
      return;
    }

    if (!admins || admins.length === 0) {
      logInfo("No admins opted into logistics notifications", { action: "notifyAdminsOfMemberChange" });
      return;
    }

    const adminIds = admins.map((a) => a.id);
    await sendPush({
      userIds: adminIds,
      title: "Member Update",
      body: `${memberName} updated their ${changeType.toLowerCase()}`,
      category: "member_logistics_notification",
    });
  })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange" }));
}
