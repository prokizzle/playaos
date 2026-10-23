import { NotificationComposer } from "@/components/admin/notification-composer";
import { PageHeader } from "@/components/page-header";

import { getNotificationHistory, sendPushNotification } from "./actions";

export default async function AdminNotificationsPage() {
  const history = await getNotificationHistory();

  return (
    <div className="space-y-6">
      <PageHeader title="Push Notifications" />
      <NotificationComposer actions={{ sendPushNotification }} history={history} />
    </div>
  );
}
