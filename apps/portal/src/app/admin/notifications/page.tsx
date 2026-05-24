import { requireAdminContext } from "@playa-os/portal-auth/context";
import { NotificationComposer } from "@playa-os/portal-ui/admin/notification-composer";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";

import { getNotificationHistory, sendPushNotification } from "./actions";

export default async function AdminNotificationsPage() {
  // Explicit entry gate (§V.V2). Actions already enforce admin internally,
  // but gating the page early rejects non-admins before any DB call.
  await requireAdminContext();
  // getNotificationHistory returns Result<T> per the server-action contract.
  // Fall back to empty history on failure rather than crashing the page; the
  // composer still works and history surfaces next refresh.
  const historyResult = await getNotificationHistory();
  const history = historyResult.success ? historyResult.data : [];

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Push Notifications</h1>
      <SectionCard noPadding>
        <NotificationComposer actions={{ sendPushNotification }} history={history} />
      </SectionCard>
    </div>
  );
}
