import Link from "next/link";

import { formatDistanceToNow } from "date-fns";
import { PartyPopper } from "lucide-react";

import type { CelebrationItem } from "@/lib/queries/admin-dashboard-feed";

interface AdminCelebrationsProps {
  items: CelebrationItem[];
}

export function AdminCelebrations({ items }: AdminCelebrationsProps) {
  return (
    <div className="card border border-warning/30 bg-warning/10 shadow">
      <div className="card-body border-warning/20 border-b">
        <div className="flex items-center gap-2">
          <PartyPopper className="h-5 w-5 text-warning" aria-hidden />
          <h2 className="font-semibold text-base-content text-lg">Celebrations</h2>
        </div>
        <p className="text-base-content/70 text-sm">
          Recent approvals, successful payments, and goal milestones worth a quick cheer.
        </p>
      </div>
      <div className="card-body pt-2">
        {items.length === 0 ? (
          <p className="text-base-content/60 text-sm">
            Approvals, payments, and milestone celebrations will show up here.
          </p>
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="block rounded-lg p-2 transition-colors hover:bg-warning/15">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <p className="font-medium text-base-content text-sm leading-snug">{item.title}</p>
                    <time
                      className="shrink-0 text-base-content/50 text-xs"
                      dateTime={item.occurredAt}
                      title={item.occurredAt}
                    >
                      {formatDistanceToNow(new Date(item.occurredAt), { addSuffix: true })}
                    </time>
                  </div>
                  {item.subtitle ? <p className="mt-0.5 text-base-content/60 text-xs">{item.subtitle}</p> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
