"use client";

import { useRef, useState } from "react";

export interface CreateShiftDialogActions {
  create: (formData: FormData) => Promise<{ error?: string; success?: boolean }>;
}

interface ShiftType {
  id: string;
  name: string;
  duration_hours: number;
}

interface CreateShiftDialogProps {
  shiftTypes: ShiftType[];
  defaultDate?: string;
  /** Event start date (YYYY-MM-DD) - date picker min bound */
  eventStartDate?: string;
  /** Event end date (YYYY-MM-DD) - date picker max bound */
  eventEndDate?: string;
  actions: CreateShiftDialogActions;
}

export function CreateShiftDialog({
  shiftTypes,
  defaultDate,
  eventStartDate,
  eventEndDate,
  actions,
}: CreateShiftDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openDialog() {
    setError(null);
    dialogRef.current?.showModal();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);
    const result = await actions.create(formData);
    setLoading(false);
    if (result.success) {
      closeDialog();
    } else if (result.error) {
      setError(result.error);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={openDialog}>
        Add Shift
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box">
          <h3 className="mb-4 font-bold text-lg">Create Shift</h3>

          {error && (
            <div className="alert alert-error mb-4">
              <span>{error}</span>
            </div>
          )}

          <form action={handleSubmit} className="space-y-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="shift_type_id">
                Shift Type
              </label>
              <select id="shift_type_id" name="shift_type_id" className="select select-bordered w-full" required>
                <option value="">Select type</option>
                {shiftTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name} ({type.duration_hours}h)
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="shift_date">
                Date
              </label>
              <input
                id="shift_date"
                name="shift_date"
                type="date"
                defaultValue={defaultDate || eventStartDate}
                min={eventStartDate}
                max={eventEndDate}
                className="input input-bordered w-full"
                required
              />
            </fieldset>

            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="start_time">
                  Start Time
                </label>
                <input id="start_time" name="start_time" type="time" className="input input-bordered w-full" required />
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="end_time">
                  End Time
                </label>
                <input id="end_time" name="end_time" type="time" className="input input-bordered w-full" required />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="max_slots">
                Max Signups
              </label>
              <input
                id="max_slots"
                name="max_slots"
                type="number"
                min="1"
                defaultValue="6"
                className="input input-bordered w-full"
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="notes">
                Notes (optional)
              </label>
              <input id="notes" name="notes" className="input input-bordered w-full" />
            </fieldset>

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={closeDialog}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? <span className="loading loading-spinner loading-sm" /> : null}
                {loading ? "Creating..." : "Create Shift"}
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
