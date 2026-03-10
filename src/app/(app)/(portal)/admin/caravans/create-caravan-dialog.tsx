"use client";

import { useRef, useState } from "react";

import { Plus } from "lucide-react";

import { createCaravan } from "./actions";

export function CreateCaravanDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    const result = await createCaravan(formData);
    setLoading(false);
    if (result.success) {
      dialogRef.current?.close();
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => dialogRef.current?.showModal()}>
        <Plus className="mr-2 h-4 w-4" />
        Create Caravan
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-md">
          <h3 className="font-bold text-lg">Create Caravan</h3>
          <p className="py-2 text-base-content/60 text-sm">Create a group for coordinated vehicle arrivals.</p>

          <form action={handleSubmit} className="space-y-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="caravan-name">
                Caravan Name *
              </label>
              <input
                id="caravan-name"
                name="name"
                placeholder="Friday Morning Entry"
                required
                className="input input-bordered w-full"
              />
            </fieldset>

            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="caravan-departure-date">
                  Departure Date *
                </label>
                <input
                  id="caravan-departure-date"
                  name="departure_date"
                  type="date"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="caravan-departure-time">
                  Time
                </label>
                <input
                  id="caravan-departure-time"
                  name="departure_time"
                  type="time"
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="caravan-meeting-point">
                Meeting Point
              </label>
              <input
                id="caravan-meeting-point"
                name="meeting_point"
                placeholder="Reno Walmart parking lot"
                className="input input-bordered w-full"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="caravan-notes">
                Notes
              </label>
              <textarea
                id="caravan-notes"
                name="notes"
                placeholder="Coordination details, radio channel, etc."
                rows={3}
                className="textarea textarea-bordered w-full"
              />
            </fieldset>

            <div className="flex justify-end gap-2 pt-4">
              <button type="button" className="btn btn-outline" onClick={() => dialogRef.current?.close()}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? "Creating..." : "Create Caravan"}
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
