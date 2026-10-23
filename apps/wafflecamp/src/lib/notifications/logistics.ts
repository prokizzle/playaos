import { getAppUrl } from "@/lib/app-url";
import { sendEmail } from "@/lib/email/client";
import { MemberChangeNotificationEmail } from "@/lib/email/templates/member-change-notification";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { sendPush } from "@/lib/notifications/push";
import { globalBackend } from "@/lib/playaos/flag";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

interface NotifyAdminsOptions {
  memberName: string;
  memberId: string;
  changeType: string;
  changeDetails: string[];
}

/**
 * Send fire-and-forget notifications to admins who have opted into logistics notifications.
 * Uses the service client to query admin profiles regardless of the calling user's RLS scope.
 */
export function notifyAdminsOfMemberChange({ memberName, memberId, changeType, changeDetails }: NotifyAdminsOptions) {
  // Under PlayaOS the admin list and its notification prefs live in PlayaOS, and
  // there is no v1 endpoint for this notice yet — never read legacy profiles.
  if (globalBackend() === "playaos") {
    logWarning("notifyAdminsOfMemberChange is disabled under PLAYAOS_BACKEND=playaos", {
      action: "notifyAdminsOfMemberChange.skipped.playaosBackend",
      extra: { changeType },
    });
    return;
  }

  const appUrl = getAppUrl();
  const profileUrl = `${appUrl}/admin/members/${memberId}`;

  // Fire-and-forget — errors are logged but never propagate to the caller
  (async () => {
    const serviceClient = createServiceClient();

    const { data: admins, error } = await serviceClient
      .from("profiles")
      .select("id, email")
      .eq("role", "admin")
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

    const sendProps = await getEmailSendProps(
      "member_change_notification",
      { memberName, changeType, profileUrl },
      { defaultSubject: `${memberName} updated their ${changeType.toLowerCase()}` },
    );
    await Promise.allSettled([
      ...admins.map((admin) =>
        sendEmail({
          to: admin.email,
          subject: sendProps.subject,
          react: MemberChangeNotificationEmail({
            memberName,
            changeType,
            changeDetails,
            profileUrl,
            content: sendProps.templateContent,
            baseContent: sendProps.baseContent,
          }),
          memberId,
          emailType: "member_logistics_notification",
        }),
      ),
      sendPush({
        userIds: adminIds,
        title: "Member Update",
        body: `${memberName} updated their ${changeType.toLowerCase()}`,
        category: "member_logistics_notification",
      }),
    ]);
  })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange" }));
}
