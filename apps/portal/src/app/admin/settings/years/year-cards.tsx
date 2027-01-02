"use client";

import { type ReactNode, useCallback, useRef, useState, useTransition } from "react";

import { usePathname, useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { withCampYearEventParam } from "@/lib/camp-year-event-param";

import { activateYear } from "../../bookkeeping/actions";
import { ActivateYearWarning } from "../../bookkeeping/components/activate-year-warning";
import { beginNewYear, finalizeYear, resyncYear, saveLessonsLearned } from "./actions";

interface YearData {
  year: number;
  status: string;
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  hasNextYear: boolean;
  /** The importer created the year and nobody verified it yet. */
  importUnverified: boolean;
  /** The year's event mapping is unresolved, so the card offers "Re-check event link". */
  eventLinkUnresolved: boolean;
  stats: {
    vendors: number;
    inventory: number;
    discounts: number;
    dates: number;
  };
}

interface YearCardsProps {
  years: YearData[];
  /** Whether the viewer has the finance role every lifecycle action needs. */
  canChangeYears: boolean;
  /** Rendered in the empty state so an org with no years can start its first one. */
  emptyAction?: ReactNode;
}

const statusBadge: Record<string, { className: string; label: string }> = {
  planning: { className: "badge-warning", label: "Planning" },
  active: { className: "badge-info", label: "Active" },
  finalized: { className: "badge-success", label: "Finalized" },
};

function formatDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

interface YearCardProps {
  year: YearData;
  canChangeYears: boolean;
  /** The org's active year, which may be this one. */
  activeYear: number | null;
  /** The org's newest finalized year. */
  lastFinalizedYear: number | null;
}

function YearCard({ year, canChangeYears, activeYear, lastFinalizedYear }: YearCardProps) {
  const [isPending, startTransition] = useTransition();
  const [confirmAction, setConfirmAction] = useState<"finalize" | "begin" | "activate" | null>(null);
  const [lessonsText, setLessonsText] = useState(year.lessons_learned ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const router = useRouter();
  const pathname = usePathname();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const badge = statusBadge[year.status] ?? { className: "badge-ghost", label: year.status };

  // Only an active year can be finalized; the lifecycle refuses a planning one.
  const canFinalize = canChangeYears && year.status === "active";
  // One active year at a time, so a planning year waits for the active one to close.
  const canActivate = canChangeYears && year.status === "planning" && activeYear === null;
  const canBeginNext = canChangeYears && year.status === "finalized" && !year.hasNextYear;
  // The lifecycle's rule: a year begun before one the camp already finished waits in planning.
  const nextFillsGap = lastFinalizedYear !== null && lastFinalizedYear > year.year + 1;
  const nextWaitsFor =
    activeYear !== null
      ? `${activeYear} is the active year`
      : nextFillsGap
        ? `${lastFinalizedYear} is already finalized`
        : null;
  // Only open years: a finalized year's re-check would archive its event, so it is refused.
  const canRecheck =
    canChangeYears && year.eventLinkUnresolved && (year.status === "planning" || year.status === "active");

  const handleFinalize = useCallback(() => {
    startTransition(async () => {
      const result = await finalizeYear(year.year);
      if (!result.success) {
        alert(result.error);
      } else {
        // The notice rides in the URL: the re-rendered list may not keep this card's state.
        router.replace(withCampYearEventParam(pathname, result.data), { scroll: false });
      }
      setConfirmAction(null);
    });
  }, [year.year, router, pathname]);

  const handleBeginNext = useCallback(() => {
    startTransition(async () => {
      const result = await beginNewYear(year.year);
      if (!result.success) {
        alert(result.error);
      } else {
        router.replace(withCampYearEventParam(pathname, result.data), { scroll: false });
      }
      setConfirmAction(null);
    });
  }, [year.year, router, pathname]);

  const handleActivate = useCallback(() => {
    startTransition(async () => {
      const result = await activateYear(year.year);
      if (!result.success) {
        alert(result.error);
      } else {
        router.replace(withCampYearEventParam(pathname, result.data), { scroll: false });
      }
      setConfirmAction(null);
    });
  }, [year.year, router, pathname]);

  const handleRecheck = useCallback(() => {
    startTransition(async () => {
      const result = await resyncYear(year.year);
      if (!result.success) {
        alert(result.error);
      } else {
        router.replace(withCampYearEventParam(pathname, result.data), { scroll: false });
      }
    });
  }, [year.year, router, pathname]);

  const handleLessonsChange = useCallback(
    (text: string) => {
      setLessonsText(text);
      setSaveStatus("idle");

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        setSaveStatus("saving");
        const result = await saveLessonsLearned(year.year, text);
        setSaveStatus(result.success ? "saved" : "idle");
      }, 1000);
    },
    [year.year],
  );

  return (
    <section className="rounded-lg bg-base-100 p-6 shadow">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-bold text-xl">{year.year}</h2>
          <span className={`badge whitespace-nowrap ${badge.className}`}>{badge.label}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRecheck && (
            <Button variant="ghost" size="sm" loading={isPending} onClick={handleRecheck}>
              Re-check event link
            </Button>
          )}
          {canFinalize && (
            <Button variant="warning" size="sm" onClick={() => setConfirmAction("finalize")}>
              Finalize {year.year}
            </Button>
          )}
          {canActivate && (
            <Button variant="primary" size="sm" onClick={() => setConfirmAction("activate")}>
              Make {year.year} active
            </Button>
          )}
          {canBeginNext && (
            <Button variant="primary" size="sm" onClick={() => setConfirmAction("begin")}>
              Begin {year.year + 1}
            </Button>
          )}
        </div>
      </div>

      {year.status === "planning" && activeYear !== null && (
        <p className="mt-3 text-base-content/70 text-sm">
          {activeYear} is the active year. Close it before you make {year.year} active.
        </p>
      )}

      {/* Timestamps & Source */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-base-content/60 text-sm">
        {year.started_at && <span>Started: {formatDate(year.started_at)}</span>}
        {year.finalized_at && <span>Finalized: {formatDate(year.finalized_at)}</span>}
        {year.rolled_from_year && <span>Rolled from: {year.rolled_from_year}</span>}
      </div>

      {/* Stats */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
          <div className="font-semibold text-lg">{year.stats.vendors}</div>
          <div className="text-base-content/60 text-xs">Vendors</div>
        </div>
        <div className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
          <div className="font-semibold text-lg">{year.stats.inventory}</div>
          <div className="text-base-content/60 text-xs">Inventory Items</div>
        </div>
        <div className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
          <div className="font-semibold text-lg">{year.stats.discounts}</div>
          <div className="text-base-content/60 text-xs">Discount Codes</div>
        </div>
        <div className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
          <div className="font-semibold text-lg">{year.stats.dates}</div>
          <div className="text-base-content/60 text-xs">Important Dates</div>
        </div>
      </div>

      {/* Lessons Learned */}
      <div className="mt-4">
        <label className="mb-1 block font-medium text-base-content/70 text-sm" htmlFor={`lessons-${year.year}`}>
          Lessons Learned
          {saveStatus === "saving" && <span className="ml-2 text-xs opacity-50">Saving...</span>}
          {saveStatus === "saved" && <span className="ml-2 text-success text-xs">Saved</span>}
        </label>
        <textarea
          id={`lessons-${year.year}`}
          className="textarea textarea-bordered w-full bg-base-200"
          rows={3}
          placeholder="What went well? What would you change?"
          value={lessonsText}
          onChange={(e) => handleLessonsChange(e.target.value)}
        />
      </div>

      {/* Confirmation Dialog */}
      {confirmAction && (
        <dialog className="modal modal-open" aria-modal="true">
          <div className="modal-box">
            {confirmAction === "finalize" && (
              <>
                <h3 className="font-bold text-lg">Finalize {year.year}?</h3>
                <p className="py-4 text-base-content/70">
                  This closes {year.year} and archives its event, which cannot be undone. The camp then has no active
                  year until you begin the next one or make another year active.
                </p>
              </>
            )}
            {confirmAction === "begin" && (
              <>
                <h3 className="font-bold text-lg">Begin {year.year + 1}?</h3>
                <p className="py-4 text-base-content/70">
                  This starts {year.year + 1}{" "}
                  {nextWaitsFor === null
                    ? "and makes it the active year right away"
                    : `in planning, because ${nextWaitsFor}`}
                  . Vendors, inventory and important dates are copied from {year.year}. Fee tiers and discount codes are
                  not.
                  {nextWaitsFor === null &&
                    ` If ${year.year + 1} already has an event with dates and a timezone, that event is published.`}
                </p>
              </>
            )}
            {confirmAction === "activate" && (
              <>
                <h3 className="font-bold text-lg">Make {year.year} active?</h3>
                <ActivateYearWarning year={year.year} importUnverified={year.importUnverified} />
              </>
            )}
            <div className="modal-action">
              <Button variant="ghost" disabled={isPending} onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmAction === "finalize" ? "warning" : "primary"}
                loading={isPending}
                onClick={{ finalize: handleFinalize, begin: handleBeginNext, activate: handleActivate }[confirmAction]}
              >
                {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
                {
                  {
                    finalize: `Finalize ${year.year}`,
                    begin: `Begin ${year.year + 1}`,
                    activate: `Make ${year.year} active`,
                  }[confirmAction]
                }
              </Button>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button" onClick={() => setConfirmAction(null)}>
              close
            </button>
          </form>
        </dialog>
      )}
    </section>
  );
}

export function YearCards({ years, canChangeYears, emptyAction }: YearCardsProps) {
  if (years.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-lg bg-base-100 p-8 text-center shadow">
        <p className="text-base-content/50">No camp years yet. Start one to begin operations.</p>
        {emptyAction}
      </div>
    );
  }

  const activeYear = years.find((year) => year.status === "active")?.year ?? null;
  const finalizedYears = years.filter((year) => year.status === "finalized").map((year) => year.year);
  const lastFinalizedYear = finalizedYears.length > 0 ? Math.max(...finalizedYears) : null;

  return (
    <div className="space-y-6">
      {!canChangeYears && (
        <p className="text-base-content/70 text-sm">You need the finance role to begin, activate or finalize a year.</p>
      )}
      {years.map((year) => (
        <YearCard
          key={year.year}
          year={year}
          canChangeYears={canChangeYears}
          activeYear={activeYear}
          lastFinalizedYear={lastFinalizedYear}
        />
      ))}
    </div>
  );
}
