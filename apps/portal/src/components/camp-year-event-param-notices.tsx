"use client";

import { useState, useTransition } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { type CampYearEventOutcome, campYearEventNotices } from "@/lib/camp-year-event-notice";
import {
  CAMP_YEAR_EVENT_PARAM,
  encodeCampYearEventOutcomes,
  parseCampYearEventParam,
} from "@/lib/camp-year-event-param";

import { CampYearEventNotices } from "./camp-year-event-notices";

interface CampYearEventParamNoticesActions {
  /** Re-check a year's event link; its outcome replaces the notices in the URL. */
  resyncYear: (year: number) => Promise<Result<CampYearEventOutcome[]>>;
}

interface CampYearEventParamNoticesProps {
  /** Omitted, the notices offer no "Re-check event link" button. */
  actions?: CampYearEventParamNoticesActions;
  /** The open (planning or active) years; only their notices offer a re-check. */
  recheckableYears?: readonly number[];
}

/**
 * The notices a camp-year lifecycle action left in the URL (`?campYearEvent=`). Dismiss drops the
 * param with router.replace, so it does not linger in a copied link. A malformed value renders
 * nothing; see camp-year-event-param.ts for why no URL text is ever shown.
 */
export function CampYearEventParamNotices({ actions, recheckableYears = [] }: CampYearEventParamNoticesProps) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A finalized year's re-check is refused (it would archive), so its notice offers none.
  const notices = campYearEventNotices(parseCampYearEventParam(searchParams.get(CAMP_YEAR_EVENT_PARAM))).map(
    (notice) =>
      notice.recheckYear !== null && !recheckableYears.includes(notice.recheckYear)
        ? { ...notice, recheckYear: null }
        : notice,
  );
  if (notices.length === 0) return null;

  function replaceParam(value: string | null) {
    const rest = new URLSearchParams(searchParams.toString());
    if (value) rest.set(CAMP_YEAR_EVENT_PARAM, value);
    else rest.delete(CAMP_YEAR_EVENT_PARAM);
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function recheck(resyncYear: CampYearEventParamNoticesActions["resyncYear"], year: number) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await resyncYear(year);
        if (!result.success) {
          setError(result.error);
          return;
        }
        replaceParam(encodeCampYearEventOutcomes(result.data));
      } catch (err) {
        logError(err, { action: "campYear.resyncYear" });
        setError("Could not re-check the event link. Please try again.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      <CampYearEventNotices
        notices={notices}
        continueAction={{ label: "Dismiss", onClick: () => replaceParam(null) }}
        recheckAction={
          actions ? { onRecheck: (year) => recheck(actions.resyncYear, year), pending: isPending } : undefined
        }
      />
    </div>
  );
}
