"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ChevronLeft } from "lucide-react";

import type { RvShelterData } from "./actions";
import { MemberSearchInput, SelectedMemberTag } from "./member-search-input";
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

export function RvShelterForm({
  actions,
  onBack,
  currentUserId,
}: {
  actions: RvShelterFormActions;
  onBack: () => void;
  currentUserId: string;
}) {
  const router = useRouter();

  const step = useShelterWizardStore((s) => s.rvStep);
  const setStep = useShelterWizardStore((s) => s.setRvStep);
  const duesPayerChoice = useShelterWizardStore((s) => s.duesPayerChoice);
  const setDuesPayerChoice = useShelterWizardStore((s) => s.setDuesPayerChoice);
  const selectedDuesPayer = useShelterWizardStore((s) => s.selectedDuesPayer);
  const setSelectedDuesPayer = useShelterWizardStore((s) => s.setSelectedDuesPayer);
  const { shelterType, name, rvLengthFt, rvAmperage, maxOccupants, mates } = useShelterWizardStore((s) => s.rvDetails);
  const setRvDetails = useShelterWizardStore((s) => s.setRvDetails);
  const addMate = useShelterWizardStore((s) => s.addRvMate);
  const removeMate = useShelterWizardStore((s) => s.removeRvMate);
  const reset = useShelterWizardStore((s) => s.reset);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleDuesPayerNext() {
    if (duesPayerChoice === "someone_else" && !selectedDuesPayer) {
      setError("Please select the person paying the RV fees.");
      return;
    }
    setError(null);
    setStep("details");
  }

  // IDs to exclude from search results (self + already-selected mates + dues payer)
  const excludedIds = [
    currentUserId,
    ...mates.map((m) => m.id),
    ...(selectedDuesPayer && duesPayerChoice === "someone_else" ? [selectedDuesPayer.id] : []),
  ];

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
      rvDuesPayerUserId: duesPayerChoice === "someone_else" && selectedDuesPayer ? selectedDuesPayer.id : null,
      mateUserIds: mates.map((m) => m.id),
    });

    if (result.success) {
      reset();
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  if (step === "dues_payer") {
    return (
      <div className="w-full max-w-lg space-y-5">
        <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={onBack} disabled={isSubmitting}>
          <ChevronLeft className="h-4 w-4" />
          Back
        </Button>

        <div>
          <h2 className="font-bold text-xl">Who is paying the RV placement fees?</h2>
          <p className="mt-1 text-base-content/60 text-sm">
            RV fees are paid by one person. You settle up with your crew outside the app.
          </p>
        </div>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <Button
            type="button"
            variant={duesPayerChoice === "me" ? "primary" : "outline"}
            size="lg"
            className="w-full justify-start gap-3"
            onClick={() => {
              setDuesPayerChoice("me");
              setSelectedDuesPayer(null);
            }}
          >
            <span className="text-xl">💳</span>
            <span className="flex flex-col items-start text-left">
              <span className="font-semibold">I am</span>
              <span className="font-normal text-xs opacity-60">I'll pay the RV placement fees</span>
            </span>
          </Button>

          <Button
            type="button"
            variant={duesPayerChoice === "someone_else" ? "primary" : "outline"}
            size="lg"
            className="w-full justify-start gap-3"
            onClick={() => setDuesPayerChoice("someone_else")}
          >
            <span className="text-xl">👤</span>
            <span className="flex flex-col items-start text-left">
              <span className="font-semibold">Someone else</span>
              <span className="font-normal text-xs opacity-60">Another camper is paying the fees</span>
            </span>
          </Button>
        </div>

        {duesPayerChoice === "someone_else" && (
          <fieldset className="fieldset">
            {selectedDuesPayer ? (
              <div className="space-y-2">
                <span className="fieldset-legend">Fee payer</span>
                <div className="flex items-center gap-2">
                  <SelectedMemberTag member={selectedDuesPayer} onRemove={() => setSelectedDuesPayer(null)} />
                </div>
              </div>
            ) : (
              <MemberSearchInput
                label="Search for fee payer"
                excludeIds={[currentUserId]}
                onSelect={(m) => setSelectedDuesPayer(m)}
              />
            )}
          </fieldset>
        )}

        <Button type="button" variant="primary" size="lg" className="w-full" onClick={handleDuesPayerNext}>
          Next
        </Button>
      </div>
    );
  }

  // step === "details"
  return (
    <form onSubmit={handleSubmit} className="w-full max-w-lg space-y-5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-1"
        onClick={() => {
          setError(null);
          setStep("dues_payer");
        }}
        disabled={isSubmitting}
      >
        <ChevronLeft className="h-4 w-4" />
        Back
      </Button>

      <div>
        <h2 className="font-bold text-xl">Tell us about your RV</h2>
        <p className="mt-1 text-base-content/60 text-sm">We'll use this to help with camp logistics.</p>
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

      <fieldset className="fieldset space-y-2">
        <MemberSearchInput
          label="Add RV mates"
          placeholder="Search for campmates to add…"
          excludeIds={excludedIds}
          onSelect={addMate}
          disabled={isSubmitting}
        />
        {mates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {mates.map((m) => (
              <SelectedMemberTag key={m.id} member={m} onRemove={() => removeMate(m.id)} disabled={isSubmitting} />
            ))}
          </div>
        )}
        <p className="text-base-content/50 text-xs">Added campmates are confirmed immediately.</p>
      </fieldset>

      <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
        {isSubmitting ? <span className="loading loading-spinner" /> : "Save my RV"}
      </Button>
    </form>
  );
}
