"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";
import type { BikeType } from "@/lib/queries/bike-interest";

import type { BikeInterestInput } from "./actions";
import type { BikeInterestScope } from "./scope";

export interface BikeInterestFormActions {
  submitBikeInterest: (input: BikeInterestInput, scope?: BikeInterestScope) => Promise<Result<{ year: number | null }>>;
}

interface BikeInterestFormProps {
  initial: { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;
  /** The nudge link's scope; omitted, the action saves to the configured camp year. */
  scope?: BikeInterestScope;
  actions: BikeInterestFormActions;
  onSuccess?: () => void;
}

type Wants = "yes" | "no" | null;
type BikeTypeState = BikeType | null;

const toWants = (v: boolean | null | undefined): Wants => (v === true ? "yes" : v === false ? "no" : null);

export function BikeInterestForm({ initial, scope, actions, onSuccess }: BikeInterestFormProps) {
  const [wants, setWants] = useState<Wants>(toWants(initial?.wants_bike_rental));
  const [type, setType] = useState<BikeTypeState>(
    initial?.wants_bike_rental === true &&
      (initial.bike_type_preference === "ebike" || initial.bike_type_preference === "pedal")
      ? initial.bike_type_preference
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = wants === "no" || (wants === "yes" && type !== null);

  const handleWantsChange = (next: Wants) => {
    setWants(next);
    if (next === "no") setType(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    setError(null);
    const payload: BikeInterestInput =
      wants === "yes"
        ? { wants_bike_rental: true, bike_type_preference: type as BikeType }
        : { wants_bike_rental: false };
    try {
      const result = await (scope ? actions.submitBikeInterest(payload, scope) : actions.submitBikeInterest(payload));
      if (!result.success) {
        setError(result.error);
        return;
      }
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your bike preference. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <fieldset className="fieldset">
        <legend className="fieldset-legend">Will you want a camp bike at the burn?</legend>
        <label className="label cursor-pointer justify-start gap-3">
          <input
            type="radio"
            name="wants"
            className="radio"
            checked={wants === "yes"}
            onChange={() => handleWantsChange("yes")}
            aria-label="Yes, I'd like one"
          />
          <span>Yes, I'd like one</span>
        </label>
        <label className="label cursor-pointer justify-start gap-3">
          <input
            type="radio"
            name="wants"
            className="radio"
            checked={wants === "no"}
            onChange={() => handleWantsChange("no")}
            aria-label="No thanks"
          />
          <span>No thanks</span>
        </label>
      </fieldset>

      {wants === "yes" && (
        <fieldset className="fieldset">
          <legend className="fieldset-legend">Which type?</legend>
          <label className="label cursor-pointer justify-start gap-3">
            <input
              type="radio"
              name="bike_type"
              className="radio"
              checked={type === "ebike"}
              onChange={() => setType("ebike")}
              aria-label="ebike"
            />
            <span>eBike</span>
          </label>
          <label className="label cursor-pointer justify-start gap-3">
            <input
              type="radio"
              name="bike_type"
              className="radio"
              checked={type === "pedal"}
              onChange={() => setType("pedal")}
              aria-label="pedal"
            />
            <span>Pedal</span>
          </label>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}

      <button type="submit" className="btn btn-primary" disabled={!valid || submitting}>
        {submitting ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
