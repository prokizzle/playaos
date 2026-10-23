"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { CalendarDays, Check, Copy, RotateCcw } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface CalendarFeedPanelActions {
  regenerateCalendarFeedToken: () => Promise<Result<{ token: string }>>;
}

interface CalendarFeedPanelProps {
  allInterviewsUrl: string;
  yourInterviewsUrl: string;
  actions: CalendarFeedPanelActions;
}

function CalendarFeedUrlRow({ label, description, url }: { label: string; description: string; url: string }) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      timeoutRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      logError(error, { action: "CalendarFeedUrlRow.copy", extra: { label } });
    }
  }

  return (
    <div className="space-y-2">
      <div>
        <h3 className="font-medium text-base-content">{label}</h3>
        <p className="text-base-content/60 text-sm">{description}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <input className="input input-bordered w-full font-mono text-xs" readOnly value={url} aria-label={label} />
        <button type="button" className="btn btn-outline" onClick={handleCopy} aria-label={`Copy ${label} feed URL`}>
          {copied ? (
            <>
              <Check className="h-4 w-4" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              Copy
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export function CalendarFeedPanel({ allInterviewsUrl, yourInterviewsUrl, actions }: CalendarFeedPanelProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleRegenerate() {
    setError(null);
    startTransition(async () => {
      const result = await actions.regenerateCalendarFeedToken();
      if (!result.success) {
        setError(result.error ?? "Failed to regenerate calendar feed token.");
        setConfirmOpen(false);
        return;
      }

      setConfirmOpen(false);
      router.refresh();
    });
  }

  return (
    <section className="card bg-base-100 shadow">
      <div className="card-body gap-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-base-content text-lg">Interview Calendar Feeds</h2>
            </div>
            <p className="mt-1 text-base-content/70 text-sm">
              Subscribe from Apple Calendar, Google Calendar, Outlook, or any app that accepts webcal feeds.
            </p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmOpen(true)}>
            <RotateCcw className="h-4 w-4" />
            Regenerate Token
          </button>
        </div>

        {error && (
          <div role="alert" className="alert alert-error">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-5">
          <CalendarFeedUrlRow
            label="Your Interviews"
            description="Only confirmed interviews assigned to you."
            url={yourInterviewsUrl}
          />
          <CalendarFeedUrlRow
            label="All Interviews"
            description="All confirmed interviews for the current year."
            url={allInterviewsUrl}
          />
        </div>

        {confirmOpen && (
          <dialog
            open
            className="modal modal-open"
            aria-labelledby="regenerate-calendar-token-title"
            onCancel={(event) => {
              if (isPending) {
                event.preventDefault();
                return;
              }
              setConfirmOpen(false);
            }}
            onClose={() => {
              if (!isPending) {
                setConfirmOpen(false);
              }
            }}
          >
            <div className="modal-box">
              <h3 id="regenerate-calendar-token-title" className="font-semibold text-lg">
                Regenerate calendar feed token?
              </h3>
              <p className="mt-3 text-base-content/70 text-sm">
                Existing calendar subscriptions will stop updating until you replace them with the new feed URLs.
              </p>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setConfirmOpen(false)}
                  disabled={isPending}
                >
                  Cancel
                </button>
                <button type="button" className="btn btn-warning" onClick={handleRegenerate} disabled={isPending}>
                  {isPending ? (
                    <span className="loading loading-spinner loading-sm" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                  Regenerate
                </button>
              </div>
            </div>
            <form method="dialog" className="modal-backdrop">
              <button type="button" aria-label="Close" onClick={() => setConfirmOpen(false)}>
                Close
              </button>
            </form>
          </dialog>
        )}
      </div>
    </section>
  );
}
