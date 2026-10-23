import Link from "next/link";

import { formatDistanceToNow } from "date-fns";
import { Activity } from "lucide-react";

import type { AdminActivityItem } from "@/lib/queries/admin-dashboard-feed";

interface AdminActivityFeedProps {
  items: AdminActivityItem[];
}

export function AdminActivityFeed({ items }: AdminActivityFeedProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-base-content/60" aria-hidden />
          <h2 className="font-semibold text-base-content text-lg">Activity</h2>
        </div>
        <p className="text-base-content/60 text-sm">Recent application workflow events for this camp year.</p>
      </div>
      <div className="card-body pt-2">
        {items.length === 0 ? (
          <p className="text-base-content/60 text-sm">No application activity recorded yet for this year.</p>
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="block rounded-lg p-2 transition-colors hover:bg-base-200/80">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <p className="font-medium text-base-content text-sm leading-snug">{item.summary}</p>
                    <time
                      className="shrink-0 text-base-content/50 text-xs"
                      dateTime={item.createdAt}
                      title={item.createdAt}
                    >
                      {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                    </time>
                  </div>
                  {item.detail ? <p className="mt-0.5 text-base-content/60 text-xs">{item.detail}</p> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link href="/admin/applications" className="mt-2 inline-block text-primary text-sm hover:underline">
          All applications →
        </Link>
      </div>
    </div>
  );
}
