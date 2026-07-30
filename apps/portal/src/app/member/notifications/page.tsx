import Link from "next/link";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { notificationCategoryLabel } from "@playa-os/portal-data/contracts/notifications";
import {
  getNotificationsLastSeenAt,
  type InboxNotification,
  listNotificationsForProfile,
} from "@playa-os/portal-data/notifications/inbox";
import { Card, PageHeader } from "@playaos/ui-kit";
import { Bell } from "lucide-react";

import { markNotificationsSeenAction } from "./actions";
import { MarkNotificationsSeen } from "./mark-seen";

/**
 * Member notification inbox (PLA-984).
 *
 * `sendPush` has always written to `notification_log` before broadcasting the toast, so this is
 * a read view over history that already existed — a member who was offline when something
 * happened previously had no way to reach it. That became user-visible with PLA-973, where a
 * group leader can edit a member's details and sign them up for shifts on their behalf.
 *
 * There is no per-item read state: `notification_log.user_ids` is an array, so per-recipient
 * state cannot live on the notification row. Unread is derived from the member's
 * `notifications_last_seen_at` high-water mark, which `MarkNotificationsSeen` advances after
 * render.
 *
 * NO DOUBLE-NOTIFY, and deliberately no realtime subscription here.
 *
 * `NotificationToastListener` is mounted in the member layout, so it is live on this page too.
 * It is safe: it toasts once per notification id (guarded by its own `seenIds` set) and only
 * toasts + prefetches — it never calls `router.refresh()`. This page subscribes to nothing, so
 * a new notification produces exactly one toast and no second alert.
 *
 * `notification_log` is realtime-published (PLA-977), so a live-updating inbox would be cheap
 * to add, and it is still left out on purpose. Two components reacting to the same channel is
 * precisely the double-notify risk above; worse, a refresh would re-run this component *after*
 * the high-water mark had been advanced, so a notification that arrived seconds earlier would
 * render as already read. The accepted trade-off is that an arrival while the inbox is open
 * toasts now and joins the list on the next navigation.
 *
 * RETENTION: unchanged. `notification_log` has never been pruned, and it is an audit trail
 * (`sendPush` calls it exactly that) as well as this inbox's data source. Adding pruning means
 * choosing to destroy audit history, which is a separate decision with its own blast radius —
 * not something to slip into a read view. The list is bounded at 100 rows per render instead.
 */

/** Relative time, coarse on purpose — an inbox does not need second precision. */
function relativeTime(iso: string, now: number): string {
  const diffMs = now - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function NotificationRow({ notification, now }: { notification: InboxNotification; now: number }) {
  const body = (
    <div className="flex items-start gap-3">
      <span
        // Decorative: "Unread" is already conveyed in text below, so this dot is aria-hidden
        // rather than duplicating it for screen readers.
        aria-hidden="true"
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.unread ? "bg-primary" : "bg-transparent"}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={notification.unread ? "font-semibold" : "font-medium"}>{notification.title}</span>
          <span className="text-base-content/50 text-xs">{notificationCategoryLabel(notification.category)}</span>
          {notification.unread ? <span className="sr-only">Unread</span> : null}
        </div>
        <p className="mt-0.5 text-base-content/70 text-sm">{notification.body}</p>
        <time className="text-base-content/50 text-xs" dateTime={notification.createdAt}>
          {relativeTime(notification.createdAt, now)}
        </time>
      </div>
    </div>
  );

  // Deep links are already carried on notifications as `data.link` — the same value the toast
  // listener uses. Rows without one are not links.
  if (notification.link) {
    return (
      <li>
        <Link
          href={notification.link}
          className="block rounded-lg px-3 py-3 transition-colors hover:bg-base-200 focus-visible:bg-base-200"
        >
          {body}
        </Link>
      </li>
    );
  }
  return <li className="px-3 py-3">{body}</li>;
}

export default async function MemberNotificationsPage() {
  const { orgId, profileId } = await requireOrgContext();

  const lastSeenAt = await getNotificationsLastSeenAt({ orgId, profileId });
  const notifications = await listNotificationsForProfile({ orgId, profileId, lastSeenAt });
  // One timestamp for every row, so relative times on a single render are mutually consistent.
  const now = Date.now();

  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" subtitle="Everything the camp has sent you, newest first." />

      {/* Advances the high-water mark after paint, so the unread markers above stay visible
          for this render and are gone on the next visit. */}
      <MarkNotificationsSeen action={markNotificationsSeenAction} />

      <Card>
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Bell className="h-8 w-8 text-base-content/30" />
            <p className="font-medium">No notifications yet</p>
            <p className="text-base-content/60 text-sm">
              Updates about your shifts, dues, and camp announcements will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-base-200">
            {notifications.map((n) => (
              <NotificationRow key={n.id} notification={n} now={now} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
