import { redirect } from "next/navigation";

import {
  AdminNotificationPreferences,
  type AdminNotificationPrefs,
} from "@/components/member/admin-notification-preferences";
import { CommunicationPreferences } from "@/components/member/communication-preferences";

import { getMember, updateAdminNotificationPreferences, updateCommunicationPreferences } from "../../profile/actions";

export default async function PreferencesPage() {
  const member = await getMember();

  if (!member) {
    redirect("/login");
  }

  const memberWithExtras = member as typeof member & {
    email_marketing_opt_in?: boolean;
    admin_notification_prefs?: AdminNotificationPrefs;
    role?: string;
  };

  const isAdmin = memberWithExtras.role === "admin" || memberWithExtras.role === "super_admin";

  return (
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Preferences</h1>
      </div>

      <div className="space-y-6">
        <CommunicationPreferences
          emailMarketingOptIn={memberWithExtras.email_marketing_opt_in ?? false}
          onToggle={updateCommunicationPreferences}
        />

        {isAdmin && (
          <AdminNotificationPreferences
            prefs={
              memberWithExtras.admin_notification_prefs ?? {
                applications: true,
                payments: true,
                shifts: true,
                logistics: true,
              }
            }
            onUpdate={updateAdminNotificationPreferences}
          />
        )}
      </div>
    </div>
  );
}
