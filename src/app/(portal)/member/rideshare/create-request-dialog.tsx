"use client";

import { useRef, useState } from "react";

import { Search } from "lucide-react";

import { createRideRequest } from "./actions";

interface CreateRequestDialogProps {
  userId: string;
}

export function CreateRequestDialog({ userId }: CreateRequestDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    const result = await createRideRequest(userId, formData);
    setLoading(false);
    if (result.success) {
      dialogRef.current?.close();
    }
  }

  return (
    <>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => dialogRef.current?.showModal()}>
        <Search className="mr-2 h-4 w-4" />
        Request Ride
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-md">
          <h3 className="font-bold text-lg">Request a Ride</h3>
          <p className="py-2 text-base-content/60">Let drivers know you need a ride to Black Rock City.</p>

          <form action={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="request-pickup-city">
                  Pickup City *
                </label>
                <input
                  id="request-pickup-city"
                  name="pickup_city"
                  placeholder="San Francisco"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="request-pickup-state">
                  State
                </label>
                <input
                  id="request-pickup-state"
                  name="pickup_state"
                  placeholder="CA"
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="request-preferred-date">
                Preferred Date
              </label>
              <input
                id="request-preferred-date"
                name="preferred_date"
                type="date"
                className="input input-bordered w-full"
              />
            </fieldset>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                name="flexible_dates"
                id="flexible_dates"
                defaultChecked
                className="checkbox checkbox-sm"
              />
              <label htmlFor="flexible_dates" className="text-sm">
                I'm flexible with dates
              </label>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="request-passengers-count">
                Number of Passengers
              </label>
              <input
                id="request-passengers-count"
                name="passengers_count"
                type="number"
                min="1"
                max="6"
                defaultValue="1"
                className="input input-bordered w-full"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="request-cargo-needs">
                Cargo Needs
              </label>
              <select id="request-cargo-needs" name="cargo_needs" className="select select-bordered w-full">
                <option value="none">No cargo</option>
                <option value="small">Small items only</option>
                <option value="medium">Medium cargo</option>
                <option value="large">Large cargo needs</option>
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="request-notes">
                Notes
              </label>
              <textarea
                id="request-notes"
                name="notes"
                placeholder="Any additional info for potential drivers"
                rows={3}
                className="textarea textarea-bordered w-full"
              />
            </fieldset>

            <div className="modal-action">
              <button type="button" className="btn btn-outline" onClick={() => dialogRef.current?.close()}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? "Posting..." : "Post Request"}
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
