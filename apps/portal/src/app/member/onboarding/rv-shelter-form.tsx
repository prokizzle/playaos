"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { ChevronLeft } from "lucide-react";

import type { RvShelterData } from "./actions";
import { MemberSearchInput, type MemberSearchResult, SelectedMemberTag } from "./member-search-input";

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

type DuesPayerChoice = "me" | "someone_else";
type RvStep = "dues_payer" | "details";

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

  // Step state
  const [step, setStep] = useState<RvStep>("dues_payer");

  // Dues payer step
  const [duesPayerChoice, setDuesPayerChoice] = useState<DuesPayerChoice>("me");
  const [selectedDuesPayer, setSelectedDuesPayer] = useState<MemberSearchResult | null>(null);

  // RV details step
  const [shelterType, setShelterType] = useState<"rv" | "trailer">("rv");
  const [name, setName] = useState("");
  const [rvLengthFt, setRvLengthFt] = useState<number | "">("");
  const [rvAmperage, setRvAmperage] = useState<30 | 50>(30);
  const [maxOccupants, setMaxOccupants] = useState(1);
  const [mates, setMates] = useState<MemberSearchResult[]>([]);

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

  function addMate(member: MemberSearchResult) {
    setMates((prev) => (prev.some((m) => m.id === member.id) ? prev : [...prev, member]));
  }

  function removeMate(id: string) {
    setMates((prev) => prev.filter((m) => m.id !== id));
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
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  if (step === "dues_payer") {
    return (
      <div className="w-full max-w-lg space-y-5">
        <button type="button" onClick={onBack} disabled={isSubmitting} className="btn btn-ghost btn-sm gap-1">
          <ChevronLeft className="h-4 w-4" />
          Back
        </button>

        <div>
          <h2 className="font-bold text-xl">Who is paying the RV placement fees?</h2>
          <p className="mt-1 text-base-content/60 text-sm">
            RV fees are paid by one person. You settle up with your crew outside the app.
          </p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setDuesPayerChoice("me");
              setSelectedDuesPayer(null);
            }}
            className={`btn btn-lg w-full justify-start gap-3 ${duesPayerChoice === "me" ? "btn-primary" : "btn-outline"}`}
          >
            <span className="text-xl">💳</span>
            <span className="flex flex-col items-start text-left">
              <span className="font-semibold">I am</span>
              <span className="font-normal text-xs opacity-60">I'll pay the RV placement fees</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDuesPayerChoice("someone_else")}
            className={`btn btn-lg w-full justify-start gap-3 ${duesPayerChoice === "someone_else" ? "btn-primary" : "btn-outline"}`}
          >
            <span className="text-xl">👤</span>
            <span className="flex flex-col items-start text-left">
              <span className="font-semibold">Someone else</span>
              <span className="font-normal text-xs opacity-60">Another camper is paying the fees</span>
            </span>
          </button>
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

        <button type="button" onClick={handleDuesPayerNext} className="btn btn-primary btn-lg w-full">
          Next
        </button>
      </div>
    );
  }

  // step === "details"
  return (
    <form onSubmit={handleSubmit} className="w-full max-w-lg space-y-5">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setStep("dues_payer");
        }}
        disabled={isSubmitting}
        className="btn btn-ghost btn-sm gap-1"
      >
        <ChevronLeft className="h-4 w-4" />
        Back
      </button>

      <div>
        <h2 className="font-bold text-xl">Tell us about your RV</h2>
        <p className="mt-1 text-base-content/60 text-sm">We'll use this to help with camp logistics.</p>
      </div>

      {error && (
        <div className="alert alert-error text-sm">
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
          onChange={(e) => setShelterType(e.target.value as "rv" | "trailer")}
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
          onChange={(e) => setName(e.target.value)}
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
            setRvLengthFt(e.target.value === "" || Number.isNaN(parsed) ? "" : parsed);
          }}
          disabled={isSubmitting}
        />
      </fieldset>

      <fieldset className="fieldset">
        <span className="fieldset-legend">Amperage</span>
        <div className="flex gap-3">
          {AMPERAGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setRvAmperage(opt.value)}
              disabled={isSubmitting}
              className={`btn flex-1 ${rvAmperage === opt.value ? "btn-primary" : "btn-outline"}`}
            >
              {opt.label}
            </button>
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
          onChange={(e) => setMaxOccupants(parseInt(e.target.value, 10) || 1)}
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

      <button type="submit" disabled={isSubmitting} className="btn btn-primary btn-lg w-full">
        {isSubmitting ? <span className="loading loading-spinner" /> : "Save my RV"}
      </button>
    </form>
  );
}
