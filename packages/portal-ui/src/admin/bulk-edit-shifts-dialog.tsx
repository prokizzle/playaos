"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { eachDayOfInterval, format, parseISO } from "date-fns";
import { Copy, Edit, Trash2 } from "lucide-react";

interface BulkEditShiftsDialogProps {
  eventStartDate?: string;
  eventEndDate?: string;
  onClearDay: (date: string) => Promise<Result<{ deletedCount: number }>>;
  onCopyDay: (sourceDate: string, targetDate: string) => Promise<Result<{ copiedCount: number; skippedCount: number }>>;
}

type EditMode = "clear" | "copy";

export function BulkEditShiftsDialog({
  eventStartDate,
  eventEndDate,
  onClearDay,
  onCopyDay,
}: BulkEditShiftsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mode, setMode] = useState<EditMode>("clear");
  const [selectedDate, setSelectedDate] = useState("");
  const [targetDate, setTargetDate] = useState("");

  // Generate available dates for selection
  const availableDates =
    eventStartDate && eventEndDate
      ? eachDayOfInterval({
          start: parseISO(eventStartDate),
          end: parseISO(eventEndDate),
        })
      : [];

  function openDialog() {
    setError(null);
    setSuccess(null);
    setSelectedDate("");
    setTargetDate("");
    dialogRef.current?.showModal();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  async function handleClearDay() {
    if (!selectedDate) {
      setError("Please select a date to clear");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    const result = await onClearDay(selectedDate);

    setLoading(false);

    if (result.success) {
      setSuccess(`Cleared ${result.data.deletedCount} shifts from ${selectedDate}`);
      setSelectedDate("");
    } else if (result.error) {
      setError(result.error);
    }
  }

  async function handleCopyDay() {
    if (!selectedDate) {
      setError("Please select a source date");
      return;
    }

    if (!targetDate) {
      setError("Please select a target date");
      return;
    }

    if (selectedDate === targetDate) {
      setError("Source and target dates must be different");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    const result = await onCopyDay(selectedDate, targetDate);

    setLoading(false);

    if (result.success) {
      setSuccess(
        `Copied ${result.data.copiedCount} shifts from ${selectedDate} to ${targetDate}; skipped ${result.data.skippedCount} existing shifts. New copies are visible to members.`,
      );
      setSelectedDate("");
      setTargetDate("");
    } else if (result.error) {
      setError(result.error);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (mode === "clear") {
      await handleClearDay();
    } else {
      await handleCopyDay();
    }
  }

  return (
    <>
      <Button variant="outline" className="gap-1" onClick={openDialog}>
        <Edit className="h-4 w-4" />
        Bulk Edit
      </Button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-md">
          <h3 className="mb-4 flex items-center gap-2 font-bold text-lg">
            <Edit className="h-5 w-5" />
            Bulk Edit Shifts
          </h3>

          {error && (
            <div className="alert alert-error mb-4">
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="alert alert-success mb-4">
              <span>{success}</span>
            </div>
          )}

          {/* Mode Toggle */}
          <div className="tabs tabs-boxed mb-4">
            <button
              type="button"
              className={`tab flex-1 gap-1 ${mode === "clear" ? "tab-active" : ""}`}
              onClick={() => {
                setMode("clear");
                setError(null);
                setSuccess(null);
              }}
            >
              <Trash2 className="h-4 w-4" />
              Clear Day
            </button>
            <button
              type="button"
              className={`tab flex-1 gap-1 ${mode === "copy" ? "tab-active" : ""}`}
              onClick={() => {
                setMode("copy");
                setError(null);
                setSuccess(null);
              }}
            >
              <Copy className="h-4 w-4" />
              Copy Day
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "clear" ? (
              <>
                <p className="text-base-content/60 text-sm">
                  Delete all shifts for a specific day. This will also remove any signups.
                </p>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="clear_date">
                    Date to Clear
                  </label>
                  {availableDates.length === 0 ? (
                    <p className="text-base-content/60 text-sm">No event dates configured.</p>
                  ) : (
                    <select
                      id="clear_date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="select select-bordered w-full"
                      required
                    >
                      <option value="">Select date</option>
                      {availableDates.map((date) => {
                        const dateStr = format(date, "yyyy-MM-dd");
                        return (
                          <option key={dateStr} value={dateStr}>
                            {format(date, "EEEE, MMM d")}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </fieldset>

                {selectedDate && (
                  <div className="rounded-lg border border-warning/20 bg-warning/10 p-3">
                    <p className="text-sm text-warning">
                      This will delete all shifts on <strong>{selectedDate}</strong> and remove any signups.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="text-base-content/60 text-sm">
                  Copy the shift structure from one day to another. Existing shifts are skipped. New copies are visible
                  to members and do not include signups.
                </p>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="source_date">
                    Source Date (copy from)
                  </label>
                  {availableDates.length === 0 ? (
                    <p className="text-base-content/60 text-sm">No event dates configured.</p>
                  ) : (
                    <select
                      id="source_date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="select select-bordered w-full"
                      required
                    >
                      <option value="">Select source date</option>
                      {availableDates.map((date) => {
                        const dateStr = format(date, "yyyy-MM-dd");
                        return (
                          <option key={dateStr} value={dateStr}>
                            {format(date, "EEEE, MMM d")}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="target_date">
                    Target Date (copy to)
                  </label>
                  <select
                    id="target_date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="select select-bordered w-full"
                    required
                    disabled={!selectedDate}
                  >
                    <option value="">Select target date</option>
                    {availableDates
                      .filter((d) => format(d, "yyyy-MM-dd") !== selectedDate)
                      .map((date) => {
                        const dateStr = format(date, "yyyy-MM-dd");
                        return (
                          <option key={dateStr} value={dateStr}>
                            {format(date, "EEEE, MMM d")}
                          </option>
                        );
                      })}
                  </select>
                </fieldset>

                {selectedDate && targetDate && (
                  <div className="rounded-lg border border-info/20 bg-info/10 p-3">
                    <p className="text-info text-sm">
                      This will copy all shifts from <strong>{selectedDate}</strong> to <strong>{targetDate}</strong>.
                      Existing shifts on the target date will not be affected.
                    </p>
                  </div>
                )}
              </>
            )}

            <div className="modal-action">
              <Button type="button" variant="ghost" onClick={closeDialog}>
                Close
              </Button>
              <Button
                type="submit"
                variant={mode === "clear" ? "error" : "primary"}
                disabled={loading || !selectedDate || (mode === "copy" && !targetDate)}
              >
                {loading ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : mode === "clear" ? (
                  <Trash2 className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {loading ? "Processing..." : mode === "clear" ? "Clear Day" : "Copy Day"}
              </Button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
