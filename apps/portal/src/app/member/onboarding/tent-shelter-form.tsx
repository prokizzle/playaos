"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ChevronLeft } from "lucide-react";

import type { TentShelterData, TentShelterType } from "./actions";
import { useShelterWizardStore } from "./use-shelter-wizard-store";

const TENT_SHELTER_TYPES: { value: TentShelterType; label: string }[] = [
  { value: "tent", label: "Tent" },
  { value: "shiftpod", label: "Shiftpod" },
  { value: "hexayurt", label: "Hexayurt" },
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck / Pickup" },
  { value: "van", label: "Van" },
  { value: "other", label: "Other" },
];

export interface TentShelterFormActions {
  createShelterAndMarkWizardDone: (data: TentShelterData) => Promise<Result<void>>;
}

export function TentShelterForm({ actions, onBack }: { actions: TentShelterFormActions; onBack: () => void }) {
  const router = useRouter();
  const { shelterType, name, maxOccupants, shelterDescription } = useShelterWizardStore((s) => s.tentDetails);
  const setTentDetails = useShelterWizardStore((s) => s.setTentDetails);
  const reset = useShelterWizardStore((s) => s.reset);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const result = await actions.createShelterAndMarkWizardDone({
      shelterType,
      name,
      maxOccupants,
      shelterDescription: shelterType === "other" ? shelterDescription : null,
    });

    if (result.success) {
      reset();
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-lg space-y-5">
      <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={onBack} disabled={isSubmitting}>
        <ChevronLeft className="h-4 w-4" />
        Back
      </Button>

      <div>
        <h2 className="font-bold text-xl">Tell us about your shelter</h2>
        <p className="mt-1 text-base-content/60 text-sm">We'll use this to help with camp logistics.</p>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="shelter-type">
          Shelter type
        </label>
        <select
          id="shelter-type"
          className="select select-bordered w-full"
          value={shelterType}
          onChange={(e) => setTentDetails({ shelterType: e.target.value as TentShelterType })}
          disabled={isSubmitting}
        >
          {TENT_SHELTER_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="shelter-name">
          Name <span className="font-normal opacity-50">(optional)</span>
        </label>
        <input
          id="shelter-name"
          type="text"
          className="input input-bordered w-full"
          placeholder="e.g. Camp Cozy Corner"
          value={name}
          onChange={(e) => setTentDetails({ name: e.target.value })}
          disabled={isSubmitting}
          maxLength={100}
        />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="max-occupants">
          Max occupants
        </label>
        <input
          id="max-occupants"
          type="number"
          className="input input-bordered w-full"
          min={1}
          max={20}
          value={maxOccupants}
          onChange={(e) => setTentDetails({ maxOccupants: parseInt(e.target.value, 10) || 1 })}
          disabled={isSubmitting}
        />
      </fieldset>

      {shelterType === "other" && (
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="shelter-description">
            Description
          </label>
          <textarea
            id="shelter-description"
            className="textarea textarea-bordered w-full"
            placeholder="Describe your shelter"
            value={shelterDescription}
            onChange={(e) => setTentDetails({ shelterDescription: e.target.value })}
            disabled={isSubmitting}
            required
            rows={3}
          />
        </fieldset>
      )}

      <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
        {isSubmitting ? <span className="loading loading-spinner" /> : "Save my shelter"}
      </Button>
    </form>
  );
}
