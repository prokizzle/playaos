"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { STATUS_BADGE } from "../constants";
import { closeYear, saveLessonsLearned, startPlanningNextYear } from "./actions";

interface YearData {
  year: number;
  status: string;
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  hasNextYear: boolean;
  stats: {
    members: number;
    dates: number;
  };
}

function formatDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function YearCard({ year }: { year: YearData }) {
  const [isPending, startTransition] = useTransition();
  const [confirmAction, setConfirmAction] = useState<"close" | "start-planning" | null>(null);
  const [actionStatus, setActionStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [lessonsText, setLessonsText] = useState(year.lessons_learned ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  const isMountedRef = useRef(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeTriggerRef = useRef<HTMLButtonElement>(null);
  const startPlanningTriggerRef = useRef<HTMLButtonElement>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const badge = STATUS_BADGE[year.status] ?? { className: "badge-ghost", label: year.status };
  const canClose = year.status === "active";
  const showStartPlanning = year.status === "finalized" && !year.hasNextYear;

  const handleClose = useCallback(() => {
    startTransition(async () => {
      setActionStatus(null);
      const result = await closeYear(year.year);
      if (!result.success) {
        setActionStatus({ type: "error", message: result.error });
        return;
      }
      setActionStatus({
        type: "success",
        message: `Year ${year.year} closed. Start planning ${year.year + 1} when ready.`,
      });
      setConfirmAction(null);
    });
  }, [year.year]);

  const handleStartPlanning = useCallback(() => {
    startTransition(async () => {
      setActionStatus(null);
      const result = await startPlanningNextYear(year.year);
      if (!result.success) {
        setActionStatus({ type: "error", message: result.error });
        return;
      }
      setActionStatus({
        type: "success",
        message: `Planning year ${year.year + 1} created. Report defaults and export views now target the new year.`,
      });
      setConfirmAction(null);
    });
  }, [year.year]);

  const handleLessonsChange = useCallback(
    (text: string) => {
      setLessonsText(text);
      setSaveStatus("idle");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        if (!isMountedRef.current) return;
        setSaveStatus("saving");
        const result = await saveLessonsLearned(year.year, text);
        if (isMountedRef.current) {
          setSaveStatus(result.success ? "saved" : "idle");
        }
      }, 1000);
    },
    [year.year],
  );

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!confirmAction) {
      lastTriggerRef.current?.focus();
      return;
    }

    const container = dialogRef.current;
    if (!container) return;

    const focusable = Array.from(
      container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    focusable[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirmAction(null);
        return;
      }

      if (event.key !== "Tab" || focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [confirmAction]);

  return (
    <section className="rounded-lg border border-base-300 bg-base-100 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="font-bold text-xl">{year.year}</h2>
          <span className={`badge ${badge.className}`}>{badge.label}</span>
        </div>
        {canClose && (
          <button
            ref={closeTriggerRef}
            type="button"
            className="btn btn-warning btn-sm"
            onClick={() => {
              lastTriggerRef.current = closeTriggerRef.current;
              setConfirmAction("close");
            }}
          >
            Close {year.year}
          </button>
        )}
      </div>
      {actionStatus && (
        <div className={`alert mt-3 ${actionStatus.type === "success" ? "alert-success" : "alert-error"} text-sm`}>
          <span>{actionStatus.message}</span>
        </div>
      )}

      {/* Timestamps */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-base-content/60 text-sm">
        {year.started_at && <span>Opened: {formatDate(year.started_at)}</span>}
        {year.finalized_at && <span>Closed: {formatDate(year.finalized_at)}</span>}
        {year.rolled_from_year && <span>Rolled from: {year.rolled_from_year}</span>}
      </div>

      {/* Stats */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {[
          { label: "Members", value: year.stats.members },
          { label: "Dates", value: year.stats.dates },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
            <div className="font-semibold text-lg">{value}</div>
            <div className="text-base-content/60 text-xs">{label}</div>
          </div>
        ))}
      </div>

      {/* Lessons Learned — only for non-closed years */}
      {year.status !== "finalized" && (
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
      )}

      {/* Start Planning prompt */}
      {showStartPlanning && (
        <div className="mt-4 rounded-lg border border-primary/30 bg-primary/10 p-4">
          <p className="font-medium text-sm">Ready to start planning {year.year + 1}?</p>
          <p className="mt-1 text-base-content/60 text-sm">
            This creates a new planning year and clones key dates from {year.year}.
          </p>
          <button
            ref={startPlanningTriggerRef}
            type="button"
            className="btn btn-primary btn-sm mt-3"
            disabled={isPending}
            onClick={() => {
              lastTriggerRef.current = startPlanningTriggerRef.current;
              setConfirmAction("start-planning");
            }}
          >
            Start Planning {year.year + 1}
          </button>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <dialog className="modal modal-open" aria-modal="true">
          <div ref={dialogRef} className="modal-box">
            {confirmAction === "close" && (
              <>
                <h3 className="font-bold text-lg">Close {year.year}?</h3>
                <p className="mt-3 text-base-content/70 text-sm">When you close this year:</p>
                <ul className="mt-2 space-y-2 text-sm">
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-success">✓</span>
                    <span>This year's records move to the Archive and remain fully accessible</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-info">→</span>
                    <span>When you start planning {year.year + 1}, key dates clone forward</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-warning">!</span>
                    <span>
                      Member attendance, shift signups, and shelter assignments are year-scoped and start fresh in{" "}
                      {year.year + 1}
                    </span>
                  </li>
                </ul>
              </>
            )}
            {confirmAction === "start-planning" && (
              <>
                <h3 className="font-bold text-lg">Start Planning {year.year + 1}?</h3>
                <p className="py-4 text-base-content/70">
                  This creates a new planning year and clones key dates from {year.year}. Member attendance starts
                  fresh.
                </p>
              </>
            )}
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${confirmAction === "close" ? "btn-warning" : "btn-primary"}`}
                disabled={isPending}
                onClick={confirmAction === "close" ? handleClose : handleStartPlanning}
              >
                {isPending && <span className="loading loading-spinner loading-sm" />}
                {confirmAction === "close" ? `Close ${year.year}` : `Start Planning ${year.year + 1}`}
              </button>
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
