import Link from "next/link";

import { cn } from "@playaos/ui-kit";
import { CalendarCheck, TriangleAlert } from "lucide-react";

import type { CampYearEventNotice } from "@/lib/camp-year-event-notice";

interface CampYearEventNoticesProps {
  notices: readonly CampYearEventNotice[];
  /** Shown after the notices when the action deferred its refresh or navigation until they are read. */
  continueAction?: { label: string; onClick: () => void };
  /** Offered on a notice whose year's event link is unresolved; omitted, no re-check button. */
  recheckAction?: { onRecheck: (year: number) => void; pending: boolean };
}

/** The outcome of a camp-year action for each year's main event, with a link to fix or review it. */
export function CampYearEventNotices({ notices, continueAction, recheckAction }: CampYearEventNoticesProps) {
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="camp-year-event-notices">
      {notices.map((notice) => (
        <div
          key={notice.message}
          role={notice.tone === "warning" ? "alert" : "status"}
          className={cn("alert text-sm", notice.tone === "warning" ? "alert-warning" : "alert-info")}
        >
          {notice.tone === "warning" ? (
            <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.message}</span>
          <Link href={notice.href} className="link link-hover font-medium">
            {notice.linkLabel}
          </Link>
          {recheckAction && notice.recheckYear !== null && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={recheckAction.pending}
              onClick={() => notice.recheckYear !== null && recheckAction.onRecheck(notice.recheckYear)}
            >
              Re-check event link
            </button>
          )}
        </div>
      ))}
      {continueAction && (
        <button type="button" className="btn btn-ghost btn-sm self-start" onClick={continueAction.onClick}>
          {continueAction.label}
        </button>
      )}
    </div>
  );
}
