"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ChevronLeft } from "lucide-react";

import type { RvShelterData } from "./actions";
import { useShelterWizardStore } from "./use-shelter-wizard-store";

const RV_SHELTER_TYPES: { value: "rv" | "trailer"; label: string }[] = [
  { value: "rv", label: "Motorhome / RV" },
  { value: "trailer", label: "Trailer" },
];

const AMPERAGE_OPTIONS: { value: 30 | 50; label: string }[] = [
  { value: 30, label: "30A" },
  { value: 50, label: "50A" },
];

export interface RvShelterFormActions {
  createRvShelterAndMarkWizardDone: (data: RvShelterData) => Promise<Result<void>>;
  markShelterWizardDone: () => Promise<Result<void>>;
}

export function RvShelterForm({ actions, onBack }: { actions: RvShelterFormActions; onBack: () => void }) {
  const router = useRouter();

  const { shelterType, name, rvLengthFt, rvAmperage, maxOccupants } = useShelterWizardStore((s) => s.rvDetails);
  const setRvDetails = useShelterWizardStore((s) => s.setRvDetails);
  const reset = useShelterWizardStore((s) => s.reset);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const result = await actions.createRvShelterAndMarkWizardDone({
      shelterType,
      name,
      rvLengthFt: rvLengthFt === "" ? null : rvLengthFt,
      rvAmperage,
      maxOccupants,
      rvDuesPayerUserId: null,
      mateUserIds: [],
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
        <h2 className="font-bold text-xl">Tell us about your RV</h2>
        <p className="mt-1 text-base-content/60 text-sm">
          We&apos;ll use this to help with camp logistics. You can invite other participants after creating it; they
          must accept before they are added.
        </p>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rv-type">
          Vehicle type
        </label>
        <select
          id="rv-type"
          className="select select-bordered w-full"
          value={shelterType}
          onChange={(e) => setRvDetails({ shelterType: e.target.value as "rv" | "trailer" })}
          disabled={isSubmitting}
        >
          {RV_SHELTER_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rv-name">
          Name <span className="font-normal opacity-50">(optional)</span>
        </label>
        <input
          id="rv-name"
          type="text"
          className="input input-bordered w-full"
          placeholder="e.g. Winnie the Winnie"
          value={name}
          onChange={(e) => setRvDetails({ name: e.target.value })}
          disabled={isSubmitting}
          maxLength={100}
        />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rv-length">
          Length (ft) <span className="font-normal opacity-50">(optional)</span>
        </label>
        <input
          id="rv-length"
          type="number"
          className="input input-bordered w-full"
          min={10}
          max={50}
          placeholder="e.g. 25"
          value={rvLengthFt}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 10);
            setRvDetails({ rvLengthFt: e.target.value === "" || Number.isNaN(parsed) ? "" : parsed });
          }}
          disabled={isSubmitting}
        />
      </fieldset>

      <fieldset className="fieldset">
        <span className="fieldset-legend">Amperage</span>
        <div className="flex gap-3">
          {AMPERAGE_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              type="button"
              variant={rvAmperage === opt.value ? "primary" : "outline"}
              className="flex-1"
              onClick={() => setRvDetails({ rvAmperage: opt.value })}
              disabled={isSubmitting}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="rv-max-occupants">
          Max occupants
        </label>
        <input
          id="rv-max-occupants"
          type="number"
          className="input input-bordered w-full"
          min={1}
          max={20}
          value={maxOccupants}
          onChange={(e) => setRvDetails({ maxOccupants: parseInt(e.target.value, 10) || 1 })}
          disabled={isSubmitting}
        />
      </fieldset>

      <p className="text-base-content/60 text-sm">
        You can invite others after creating your RV. They must accept before they are added to the shelter.
      </p>

      <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
        {isSubmitting ? <span className="loading loading-spinner" /> : "Save my RV"}
      </Button>
    </form>
  );
}
