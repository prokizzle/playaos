import { redirect } from "next/navigation";

import { AdminNotificationPreferences } from "@/components/member/admin-notification-preferences";
import { CommunicationPreferences } from "@/components/member/communication-preferences";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { updateAdminNotificationPreferences, updateCommunicationPreferences } from "../../profile/actions";

export default async function PreferencesPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) redirect("/login");
  const preferences = await domains.preferences.get(member.id);

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="mb-8 font-bold text-3xl">Preferences</h1>

      <div className="space-y-6">
        <CommunicationPreferences
          emailMarketingOptIn={preferences.emailMarketingOptIn}
          onToggle={updateCommunicationPreferences}
        />

        {preferences.adminNotifications && (
          <AdminNotificationPreferences
            prefs={preferences.adminNotifications}
            onUpdate={updateAdminNotificationPreferences}
          />
        )}
      </div>
    </div>
  );
}
