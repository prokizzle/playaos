"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Car } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface CreateOfferDialogActions {
  createRideOffer: (formData: FormData) => Promise<Result<void>>;
}

interface CreateOfferDialogProps {
  actions: CreateOfferDialogActions;
}

export function CreateOfferDialog({ actions }: CreateOfferDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenDialog() {
    setError(null);
    setLoading(false);
    dialogRef.current?.showModal();
  }

  function handleCloseDialog() {
    setError(null);
    setLoading(false);
    dialogRef.current?.close();
  }

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);
    try {
      const result = await actions.createRideOffer(formData);
      if (result.success) {
        dialogRef.current?.close();
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Unable to post ride right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenDialog}>
        <Car className="mr-2 h-4 w-4" />
        Offer Ride
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-h-[90vh] max-w-md overflow-y-auto">
          <h3 className="font-bold text-lg">Offer a Ride</h3>
          <p className="py-2 text-base-content/60">Share your ride to Black Rock City with fellow campers.</p>
          {error && (
            <div role="alert" className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}

          <form action={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-departure-city">
                  Departure City *
                </label>
                <input
                  id="offer-departure-city"
                  name="departure_city"
                  placeholder="San Francisco"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-departure-state">
                  State
                </label>
                <input
                  id="offer-departure-state"
                  name="departure_state"
                  placeholder="CA"
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-departure-date">
                  Departure Date *
                </label>
                <input
                  id="offer-departure-date"
                  name="departure_date"
                  type="date"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-departure-time">
                  Time
                </label>
                <input
                  id="offer-departure-time"
                  name="departure_time"
                  type="time"
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="offer-destination">
                Destination
              </label>
              <input
                id="offer-destination"
                name="destination"
                defaultValue="Black Rock City"
                className="input input-bordered w-full"
              />
            </fieldset>

            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-seats-available">
                  Seats Available *
                </label>
                <input
                  id="offer-seats-available"
                  name="seats_available"
                  type="number"
                  min="1"
                  max="10"
                  defaultValue="2"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="offer-seats-total">
                  Total Seats *
                </label>
                <input
                  id="offer-seats-total"
                  name="seats_total"
                  type="number"
                  min="1"
                  max="10"
                  defaultValue="4"
                  required
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="offer-cargo-space">
                Cargo Space
              </label>
              <select id="offer-cargo-space" name="cargo_space" className="select select-bordered w-full">
                <option value="none">No cargo space</option>
                <option value="small">Small items only</option>
                <option value="medium">Medium cargo</option>
                <option value="large">Large cargo space</option>
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="offer-vehicle-description">
                Vehicle Description
              </label>
              <input
                id="offer-vehicle-description"
                name="vehicle_description"
                placeholder="2020 Toyota 4Runner, Silver"
                className="input input-bordered w-full"
              />
            </fieldset>

            <div className="flex items-center gap-2">
              <input type="checkbox" name="has_vehicle_pass" id="has_vehicle_pass" className="checkbox checkbox-sm" />
              <label htmlFor="has_vehicle_pass" className="text-sm">
                I have a Vehicle Pass
              </label>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="offer-notes">
                Notes
              </label>
              <textarea
                id="offer-notes"
                name="notes"
                placeholder="Any additional details (music preferences, stops planned, etc.)"
                rows={3}
                className="textarea textarea-bordered w-full"
              />
            </fieldset>

            <div className="modal-action">
              <button type="button" className="btn btn-outline" onClick={handleCloseDialog}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? "Posting..." : "Post Ride"}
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
