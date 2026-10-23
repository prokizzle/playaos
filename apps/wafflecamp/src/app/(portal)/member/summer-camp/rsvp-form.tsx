"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";

import { NightPicker } from "./night-picker";
import type { SummerCampEvent, SummerCampRSVP } from "./types";

export interface RSVPFormActions {
  submitRSVP: (eventId: string, formData: FormData) => Promise<Result<void>>;
  cancelRSVP: (rsvpId: string) => Promise<Result<void>>;
}

interface RSVPFormProps {
  event: SummerCampEvent;
  existingRsvp: SummerCampRSVP | null;
  actions: RSVPFormActions;
}

export function RSVPForm({ event, existingRsvp, actions }: RSVPFormProps) {
  const [loading, setLoading] = useState(false);
  const [isDayTrip, setIsDayTrip] = useState(existingRsvp?.is_day_trip_only ?? false);
  const [selectedNights, setSelectedNights] = useState<string[]>(existingRsvp?.nights_attending ?? []);

  const availableNights = event.available_nights ?? [];
  const costPerNight = Number(event.cost_per_night ?? 0);
  const foodCost = Number(event.food_cost_per_person ?? 0);

  const estimatedCost = isDayTrip ? foodCost : selectedNights.length * costPerNight + foodCost;

  function handleToggleNight(night: string) {
    setSelectedNights((prev) => (prev.includes(night) ? prev.filter((n) => n !== night) : [...prev, night]));
  }

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    formData.set("nights_attending", JSON.stringify(isDayTrip ? [] : selectedNights));
    formData.set("is_day_trip_only", isDayTrip ? "true" : "false");
    await actions.submitRSVP(event.id, formData);
    setLoading(false);
  }

  async function handleCancel() {
    if (!existingRsvp) return;
    if (!confirm("Are you sure you want to cancel your RSVP?")) return;

    setLoading(true);
    await actions.cancelRSVP(existingRsvp.id);
    setLoading(false);
  }

  if (existingRsvp?.status === "confirmed") {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-base-content/60 text-sm">Staying</p>
            <p className="font-medium">
              {existingRsvp.is_day_trip_only
                ? "Day trip only"
                : `${(existingRsvp.nights_attending ?? []).length} nights`}
            </p>
          </div>
          {existingRsvp.dietary_restrictions && (
            <div>
              <p className="text-base-content/60 text-sm">Dietary Restrictions</p>
              <p className="font-medium">{existingRsvp.dietary_restrictions}</p>
            </div>
          )}
        </div>

        <button type="button" className="btn btn-outline" onClick={handleCancel} disabled={loading}>
          {loading ? "Cancelling..." : "Cancel RSVP"}
        </button>
      </div>
    );
  }

  return (
    <form action={handleSubmit} className="space-y-4">
      {/* Day trip toggle */}
      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="checkbox"
          checked={isDayTrip}
          onChange={(e) => setIsDayTrip(e.target.checked)}
        />
        <div>
          <span className="font-medium">Day trip only</span>
          <p className="text-base-content/60 text-xs">
            I'll come to the container yard during the day but won't stay overnight.
          </p>
        </div>
      </label>

      {/* Night picker — hidden when day trip */}
      {!isDayTrip && availableNights.length > 0 && (
        <NightPicker
          availableNights={availableNights}
          selectedNights={selectedNights}
          onToggle={handleToggleNight}
          disabled={loading}
        />
      )}

      {/* Cost estimate */}
      {estimatedCost > 0 && (
        <div className="rounded-lg bg-base-200 p-3 text-sm">
          <span className="text-base-content/60">Estimated cost: </span>
          <span className="font-semibold">${estimatedCost.toFixed(2)}</span>
          {!isDayTrip && selectedNights.length > 0 && costPerNight > 0 && (
            <span className="text-base-content/50">
              {" "}
              ({selectedNights.length} {selectedNights.length === 1 ? "night" : "nights"} x ${costPerNight.toFixed(2)} +
              ${foodCost.toFixed(2)} food)
            </span>
          )}
        </div>
      )}

      {/* Dietary Restrictions */}
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rsvp-dietary-restrictions">
          Dietary Restrictions
        </label>
        <textarea
          id="rsvp-dietary-restrictions"
          name="dietary_restrictions"
          placeholder="Vegan, gluten-free, allergies, etc."
          rows={2}
          defaultValue={existingRsvp?.dietary_restrictions ?? ""}
          className="textarea textarea-bordered w-full"
        />
      </fieldset>

      {/* Notes */}
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rsvp-notes">
          Notes
        </label>
        <textarea
          id="rsvp-notes"
          name="notes"
          placeholder="Anything else we should know?"
          rows={2}
          defaultValue={existingRsvp?.notes ?? ""}
          className="textarea textarea-bordered w-full"
        />
      </fieldset>

      <div className="flex gap-2">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading || (!isDayTrip && selectedNights.length === 0 && availableNights.length > 0)}
        >
          {loading ? "Submitting..." : existingRsvp ? "Update RSVP" : "Confirm RSVP"}
        </button>

        {existingRsvp && (
          <button type="button" className="btn btn-outline" onClick={handleCancel} disabled={loading}>
            Cancel RSVP
          </button>
        )}
      </div>
    </form>
  );
}
