"use client";

import { type ReactNode, useCallback, useRef, useState, useTransition } from "react";

import { usePathname, useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { withCampYearEventParam } from "@/lib/camp-year-event-param";

import { beginNewYear, finalizeYear, resyncYear, saveLessonsLearned } from "./actions";

interface YearData {
  year: number;
  status: string;
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  hasNextYear: boolean;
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

function YearCard({ year }: { year: YearData }) {
  const [isPending, startTransition] = useTransition();
  const [confirmAction, setConfirmAction] = useState<"finalize" | "begin" | null>(null);
  const [lessonsText, setLessonsText] = useState(year.lessons_learned ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const router = useRouter();
  const pathname = usePathname();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const badge = statusBadge[year.status] ?? { className: "badge-ghost", label: year.status };

  const canFinalize = year.status === "planning" || year.status === "active";
  const canBeginNext = year.status === "finalized" && !year.hasNextYear;
  // Only open years: a finalized year's re-check would archive its event, so it is refused.
  const canRecheck = year.eventLinkUnresolved && (year.status === "planning" || year.status === "active");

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
          {canBeginNext && (
            <Button variant="primary" size="sm" onClick={() => setConfirmAction("begin")}>
              Begin {year.year + 1}
            </Button>
          )}
        </div>
      </div>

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
                  This marks {year.year} as complete. You can still begin a new year from it afterward.
                </p>
              </>
            )}
            {confirmAction === "begin" && (
              <>
                <h3 className="font-bold text-lg">Begin {year.year + 1}?</h3>
                <p className="py-4 text-base-content/70">
                  This will create a new planning year and clone vendors, inventory, discount codes, and important dates
                  from {year.year}. Member attendance will be reset.
                </p>
              </>
            )}
            <div className="modal-action">
              <Button variant="ghost" disabled={isPending} onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmAction === "finalize" ? "warning" : "primary"}
                loading={isPending}
                onClick={confirmAction === "finalize" ? handleFinalize : handleBeginNext}
              >
                {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
                {confirmAction === "finalize" ? `Finalize ${year.year}` : `Begin ${year.year + 1}`}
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

export function YearCards({ years, emptyAction }: YearCardsProps) {
  if (years.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-lg bg-base-100 p-8 text-center shadow">
        <p className="text-base-content/50">No camp years yet. Start one to begin operations.</p>
        {emptyAction}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {years.map((year) => (
        <YearCard key={year.year} year={year} />
      ))}
    </div>
  );
}
