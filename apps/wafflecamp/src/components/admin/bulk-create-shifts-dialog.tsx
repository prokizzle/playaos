"use client";

import { useRef, useState } from "react";

import { eachDayOfInterval, format, parseISO } from "date-fns";
import { Calendar, Copy } from "lucide-react";

interface ShiftType {
  id: string;
  name: string;
  duration_hours: number;
}

interface BulkCreateShiftsDialogProps {
  shiftTypes: ShiftType[];
  eventStartDate?: string;
  eventEndDate?: string;
  onBulkCreate: (
    shiftTypeId: string,
    dates: string[],
    startTime: string,
    endTime: string,
    maxSlots: number,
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
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("12:00");
  const [maxSlots, setMaxSlots] = useState(6);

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

    setLoading(true);
    setError(null);

    const result = await onBulkCreate(shiftTypeId, selectedDates.sort(), startTime, endTime, maxSlots);

    setLoading(false);

    if (result.success) {
      closeDialog();
    } else if (result.error) {
      setError(result.error);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-outline gap-1" onClick={openDialog}>
        <Copy className="h-4 w-4" />
        Bulk Create
      </button>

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

            {/* Time and Slots */}
            <div className="grid grid-cols-3 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="bulk_start_time">
                  Start Time
                </label>
                <input
                  id="bulk_start_time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="input input-bordered w-full"
                  required
                />
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="bulk_end_time">
                  End Time
                </label>
                <input
                  id="bulk_end_time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="input input-bordered w-full"
                  required
                />
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="bulk_max_slots">
                  Max Signups
                </label>
                <input
                  id="bulk_max_slots"
                  type="number"
                  min="1"
                  value={maxSlots}
                  onChange={(e) => setMaxSlots(parseInt(e.target.value, 10) || 6)}
                  className="input input-bordered w-full"
                  required
                />
              </fieldset>
            </div>

            {/* Date Selection */}
            <fieldset className="fieldset">
              <div className="mb-2 flex items-center justify-between">
                <legend className="fieldset-legend">Select Dates ({selectedDates.length} selected)</legend>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-xs btn-ghost" onClick={selectAllDates}>
                    Select All
                  </button>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={clearAllDates}>
                    Clear
                  </button>
                </div>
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
            {selectedDates.length > 0 && (
              <div className="rounded-lg border border-info/20 bg-info/10 p-3">
                <p className="text-info text-sm">
                  This will create <strong>{selectedDates.length}</strong> shifts with {maxSlots} slots each.
                </p>
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={closeDialog}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading || selectedDates.length === 0 || !shiftTypeId}
              >
                {loading ? <span className="loading loading-spinner loading-sm" /> : <Copy className="h-4 w-4" />}
                {loading ? "Creating..." : `Create ${selectedDates.length} Shifts`}
              </button>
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
