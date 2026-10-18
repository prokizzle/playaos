"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Loader2 } from "lucide-react";

import type { ShelterType } from "../contracts";
import { useOnboardingNavigation as useRouter } from "../flow-context";
import { TENT_SHELTER_TYPES } from "../shelter-wizard.constants";
import type { ShelterWizardActions, TentFormState } from "../shelter-wizard.types";
import { ShareListingScreen } from "./share-listing-screen";
import { ShelterNameInput } from "./shelter-name-input";

interface TentFormProps {
  actions: ShelterWizardActions;
  onBack: () => void;
  firstName: string;
}

export function TentForm({ actions, onBack, firstName }: TentFormProps): JSX.Element {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedShelter, setSavedShelter] = useState<{ shareUrl: string | null } | null>(null);
  const [form, setForm] = useState<TentFormState>({
    name: "",
    shelter_type: "tent",
    max_occupants: 1,
    has_space_for_others: false,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await actions.createShelterAndMarkWizardDone({
        name: form.name,
        shelter_type: form.shelter_type,
        max_occupants: form.max_occupants,
        hasSpaceForOthers: form.has_space_for_others,
      });
      if (result.success) {
        setSavedShelter(result.data);
        if (!result.data.shareUrl) await router.refresh();
      } else setError(result.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Shelter progress could not be refreshed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (savedShelter) {
    return <ShareListingScreen shareUrl={savedShelter.shareUrl} onContinue={router.refresh} error={error} />;
  }

  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <div>
          <button type="button" onClick={onBack} disabled={isSubmitting} className="btn btn-ghost btn-sm mb-4">
            ← Back
          </button>
          <h1 className="font-bold text-2xl">Your Shelter</h1>
          <p className="mt-2 text-base-content/60">Tell us about your tent or personal shelter.</p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <ShelterNameInput
            generateName={actions.generateShelterName}
            id="shelter-name"
            value={form.name}
            onChange={(name) => setForm((prev) => ({ ...prev, name }))}
            shelterType={form.shelter_type}
            firstName={firstName}
            disabled={isSubmitting}
          />

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="shelter-type">
              Shelter type
            </label>
            <select
              id="shelter-type"
              className="select select-bordered w-full"
              value={form.shelter_type}
              onChange={(e) => setForm((prev) => ({ ...prev, shelter_type: e.target.value as ShelterType }))}
              disabled={isSubmitting}
              required
            >
              {TENT_SHELTER_TYPES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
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
              value={form.max_occupants}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, max_occupants: Math.max(1, parseInt(e.target.value, 10) || 1) }))
              }
              disabled={isSubmitting}
              required
            />
          </fieldset>

          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="checkbox"
              checked={form.has_space_for_others}
              onChange={(e) => setForm((prev) => ({ ...prev, has_space_for_others: e.target.checked }))}
              disabled={isSubmitting}
            />
            <span className="text-sm">I have space available for others</span>
          </label>

          <button type="submit" className="btn btn-primary w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Set Up Shelter & Continue"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
