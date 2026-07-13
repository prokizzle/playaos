"use client";

import { useRef, useState } from "react";

import { Button } from "@playaos/ui-kit";
import { eachDayOfInterval, format, parseISO } from "date-fns";
import { Calendar, Copy, Plus, Trash2 } from "lucide-react";

interface ShiftType {
  id: string;
  name: string;
  duration_hours: number;
}

interface ShiftWindow {
  startTime: string;
  endTime: string;
  maxSlots: number;
}

// Local UI row: a stable id keeps React keys correct across add/remove reordering.
interface WindowRow extends ShiftWindow {
  id: string;
}

// Mirror of MAX_BULK_SHIFTS in the bulkCreateShifts server action — the server is authoritative;
// this is a friendlier client-side guard so the admin sees the limit before submitting.
const MAX_BULK_SHIFTS = 500;

// Monotonic counter for stable, unique React keys — no crypto dependency (SSR / older-browser safe).
// React keys are never serialized into HTML, so a server/client counter divergence can't affect
// hydration; the id only needs to be stable and unique within a single dialog instance's list.
let windowIdSeq = 0;
function newWindowRow(win: ShiftWindow): WindowRow {
  windowIdSeq += 1;
  return { ...win, id: `w${windowIdSeq}` };
}

function minutesBetween(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const DEFAULT_WINDOW: ShiftWindow = { startTime: "09:00", endTime: "12:00", maxSlots: 6 };
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

interface BulkCreateShiftsDialogProps {
  shiftTypes: ShiftType[];
  eventStartDate?: string;
  eventEndDate?: string;
  onBulkCreate: (
    shiftTypeId: string,
    dates: string[],
    windows: ShiftWindow[],
  ) => Promise<{ error?: string; success?: boolean }>;
}

export function BulkCreateShiftsDialog({
  shiftTypes,
  eventStartDate,
  eventEndDate,
  onBulkCreate,
}: BulkCreateShiftsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [shiftTypeId, setShiftTypeId] = useState("");
  // Lazy initializer so newWindowRow runs once (not on every render).
  const [windows, setWindows] = useState<WindowRow[]>(() => [newWindowRow(DEFAULT_WINDOW)]);

  const totalShifts = selectedDates.length * windows.length;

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
    setSelectedDates([]);
    setShiftTypeId("");
    setWindows([newWindowRow(DEFAULT_WINDOW)]);
    dialogRef.current?.showModal();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  function toggleDate(date: string) {
    setSelectedDates((prev) => (prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date]));
  }

  function selectAllDates() {
    setSelectedDates(availableDates.map((d) => format(d, "yyyy-MM-dd")));
  }

  function clearAllDates() {
    setSelectedDates([]);
  }

  // Seed the next window back-to-back after the last one (same duration) so the default add is a
  // distinct, non-overlapping slot rather than a duplicate.
  function addWindow() {
    setWindows((prev) => {
      const last = prev[prev.length - 1];
      const duration = minutesBetween(last.startTime, last.endTime);
      const startTime = last.endTime;
      const endTime = duration > 0 ? addMinutes(startTime, duration) : "";
      // Fall back to a valid default when the previous row is incomplete/invalid (e.g. a cleared time
      // input) or when a back-to-back seed would wrap past midnight into a start >= end row.
      if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime) || endTime <= startTime) {
        return [...prev, newWindowRow({ ...DEFAULT_WINDOW, maxSlots: last.maxSlots })];
      }
      return [...prev, newWindowRow({ startTime, endTime, maxSlots: last.maxSlots })];
    });
  }

  function removeWindow(id: string) {
    setWindows((prev) => (prev.length > 1 ? prev.filter((w) => w.id !== id) : prev));
  }

  function updateWindow(id: string, patch: Partial<ShiftWindow>) {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!shiftTypeId) {
      setError("Please select a shift type");
      return;
    }

    if (selectedDates.length === 0) {
      setError("Please select at least one date");
      return;
    }

    if (windows.some((w) => w.startTime >= w.endTime)) {
      setError("Each time window's end time must be after its start time");
      return;
    }

    const slots = new Set(windows.map((w) => `${w.startTime}-${w.endTime}`));
    if (slots.size !== windows.length) {
      setError("Remove duplicate time windows (two windows share the same start and end time)");
      return;
    }

    if (totalShifts > MAX_BULK_SHIFTS) {
      setError(`Too many shifts (${totalShifts}). Reduce dates or time windows (max ${MAX_BULK_SHIFTS}).`);
      return;
    }

    setLoading(true);
    setError(null);

    const result = await onBulkCreate(
      shiftTypeId,
      [...selectedDates].sort(),
      windows.map(({ startTime, endTime, maxSlots }) => ({ startTime, endTime, maxSlots })),
    );

    setLoading(false);

    if (result.success) {
      closeDialog();
    } else if (result.error) {
      setError(result.error);
    }
  }

  return (
    <>
      <Button variant="outline" className="gap-1" onClick={openDialog}>
        <Copy className="h-4 w-4" />
        Bulk Create
      </Button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-2xl">
          <h3 className="mb-4 flex items-center gap-2 font-bold text-lg">
            <Calendar className="h-5 w-5" />
            Bulk Create Shifts
          </h3>

          {error && (
            <div className="alert alert-error mb-4">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Shift Type */}
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="bulk_shift_type_id">
                Shift Type
              </label>
              <select
                id="bulk_shift_type_id"
                value={shiftTypeId}
                onChange={(e) => setShiftTypeId(e.target.value)}
                className="select select-bordered w-full"
                required
              >
                <option value="">Select type</option>
                {shiftTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name} ({type.duration_hours}h)
                  </option>
                ))}
              </select>
            </fieldset>

            {/* Time Windows — each selected date gets one shift per window */}
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Time Windows</legend>
              <div className="mb-2 flex justify-end">
                <Button type="button" variant="ghost" size="xs" className="gap-1" onClick={addWindow}>
                  <Plus className="h-3 w-3" />
                  Add time window
                </Button>
              </div>
              <div className="space-y-2">
                {windows.map((window) => (
                  <div key={window.id} className="flex items-end gap-2">
                    <div className="grid flex-1 grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-base-content/60 text-xs">Start</span>
                        <input
                          type="time"
                          value={window.startTime}
                          onChange={(e) => updateWindow(window.id, { startTime: e.target.value })}
                          className="input input-bordered input-sm w-full"
                          required
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-base-content/60 text-xs">End</span>
                        <input
                          type="time"
                          value={window.endTime}
                          onChange={(e) => updateWindow(window.id, { endTime: e.target.value })}
                          className="input input-bordered input-sm w-full"
                          required
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-base-content/60 text-xs">Max signups</span>
                        <input
                          type="number"
                          min="1"
                          value={window.maxSlots}
                          onChange={(e) => updateWindow(window.id, { maxSlots: parseInt(e.target.value, 10) || 1 })}
                          className="input input-bordered input-sm w-full"
                          required
                        />
                      </label>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-error"
                      aria-label="Remove time window"
                      disabled={windows.length === 1}
                      onClick={() => removeWindow(window.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </fieldset>

            {/* Date Selection */}
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Select Dates ({selectedDates.length} selected)</legend>
              <div className="mb-2 flex justify-end gap-2">
                <Button type="button" variant="ghost" size="xs" onClick={selectAllDates}>
                  Select All
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={clearAllDates}>
                  Clear
                </Button>
              </div>

              {availableDates.length === 0 ? (
                <p className="text-base-content/60 text-sm">
                  No event dates configured. Add dates in Settings → Dates first.
                </p>
              ) : (
                <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto rounded-lg bg-base-200 p-2">
                  {availableDates.map((date) => {
                    const dateStr = format(date, "yyyy-MM-dd");
                    const isSelected = selectedDates.includes(dateStr);
                    return (
                      <label
                        key={dateStr}
                        className={`flex cursor-pointer items-center gap-2 rounded p-2 transition-colors ${
                          isSelected ? "border border-primary bg-primary/20" : "bg-base-100 hover:bg-base-300"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleDate(dateStr)}
                          className="checkbox checkbox-sm checkbox-primary"
                        />
                        <span className="text-sm">{format(date, "EEE M/d")}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>

            {/* Preview */}
            {totalShifts > 0 && (
              <div className="rounded-lg border border-info/20 bg-info/10 p-3">
                <p className="text-info text-sm">
                  This will create <strong>{totalShifts}</strong> shifts ({selectedDates.length} date
                  {selectedDates.length === 1 ? "" : "s"} × {windows.length} time window
                  {windows.length === 1 ? "" : "s"}).
                </p>
              </div>
            )}

            <div className="modal-action">
              <Button type="button" variant="ghost" onClick={closeDialog}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={loading || totalShifts === 0 || !shiftTypeId}>
                {loading ? <span className="loading loading-spinner loading-sm" /> : <Copy className="h-4 w-4" />}
                {loading ? "Creating..." : `Create ${totalShifts} Shift${totalShifts === 1 ? "" : "s"}`}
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
