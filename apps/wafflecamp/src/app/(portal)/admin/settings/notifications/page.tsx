import Link from "next/link";
import { redirect } from "next/navigation";

import { updateAdminNotificationPreferences } from "@/app/(portal)/member/profile/actions";
import { AdminNotificationPreferences } from "@/components/member/admin-notification-preferences";
import { PageHeader } from "@/components/page-header";
import { profileHasAdminPortalAccess } from "@/lib/auth/admin-portal-access";
import { logError } from "@/lib/errors/logger";
import { mergeAdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

/**
 * Admin notification preferences (email categories, shift coverage alerts).
 * Shift coverage gap alerts are off until each admin enables them here or in Member → Preferences.
 */
export default async function AdminNotificationSettingsPage() {
  const prefs = await (async () => {
    if (globalBackend() === "playaos") {
      const { domains, member } = await requirePlayaosMember();
      if (
        !profileHasAdminPortalAccess({
          role: member.role,
          admin_roles: member.adminRoles,
          is_developer: member.isDeveloper,
        })
      )
        redirect("/member/dashboard");
      return mergeAdminNotificationPrefs((await domains.preferences.get(member.id)).adminNotifications);
    }
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("admin_notification_prefs, role, admin_roles, is_developer")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) {
      logError(profileError, { action: "AdminNotificationSettingsPage.profile", extra: { userId: user.id } });
      throw new Error("Failed to load profile for notification settings", { cause: profileError });
    }
    if (!profile || !profileHasAdminPortalAccess(profile)) redirect("/member/dashboard");
    return mergeAdminNotificationPrefs(profile.admin_notification_prefs);
  })();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <div className="mt-2">
          <PageHeader
            title="Notification preferences"
            subtitle="Choose which admin emails and alerts you receive. Shift coverage alerts stay off until you opt in."
          />
        </div>
      </div>

      <p className="text-base-content/60 text-sm">
        The same settings are available under Member view → Preferences. Changes apply to your account only.
      </p>
      <AdminNotificationPreferences prefs={prefs} onUpdate={updateAdminNotificationPreferences} />
    </div>
  );
}
