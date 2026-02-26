import { NotificationComposer } from "@/components/admin/notification-composer";

import { getNotificationHistory, sendPushNotification } from "./actions";

export default async function AdminNotificationsPage() {
  const history = await getNotificationHistory();

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Push Notifications</h1>
      <NotificationComposer actions={{ sendPushNotification }} history={history} />
    </div>
  );
}
