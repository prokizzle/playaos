"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

import type { MemberSearchResult } from "./member-search-input";
import { MemberSearchInput, SelectedMemberTag } from "./member-search-input";
import type { ShelterSearchResult } from "./use-shelter-wizard-store";
import { useShelterWizardStore } from "./use-shelter-wizard-store";

interface JoinShelterFormActions {
  requestShelterJoin: (shelterId: string) => Promise<Result<void>>;
}

interface Props {
  actions: JoinShelterFormActions;
  onBack: () => void;
}

export function JoinShelterForm({ actions, onBack }: Props) {
  const router = useRouter();
  const step = useShelterWizardStore((s) => s.joinStep);
  const setStep = useShelterWizardStore((s) => s.setJoinStep);
  const selectedOwner = useShelterWizardStore((s) => s.selectedOwner);
  const setSelectedOwner = useShelterWizardStore((s) => s.setSelectedOwner);
  const shelters = useShelterWizardStore((s) => s.shelters);
  const setShelters = useShelterWizardStore((s) => s.setShelters);
  const selectedShelter = useShelterWizardStore((s) => s.selectedShelter);
  const setSelectedShelter = useShelterWizardStore((s) => s.setSelectedShelter);
  const sentSummary = useShelterWizardStore((s) => s.sentSummary);
  const completeJoinRequest = useShelterWizardStore((s) => s.completeJoinRequest);
  const [isLoadingShelters, setIsLoadingShelters] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOwnerSelect(member: MemberSearchResult) {
    setSelectedOwner(member);
    setShelters([]);
    setSelectedShelter(null);
    setError(null);

    // Fetch shelters owned by this member
    setIsLoadingShelters(true);
    try {
      const res = await fetch(`/api/member/shelters?ownerId=${encodeURIComponent(member.id)}`);
      if (!res.ok) throw new Error("Failed to fetch shelters");
      const data = (await res.json()) as { shelters: ShelterSearchResult[] };
      setShelters(data.shelters);
    } catch (err) {
      logError(err, { action: "join-shelter-form/fetchShelters", extra: { ownerId: member.id } });
      setError("Could not load shelters. Please try again.");
    } finally {
      setIsLoadingShelters(false);
    }
  }

  async function handleSubmit() {
    if (!selectedShelter) return;
    setStep("confirm");
  }

  async function handleConfirm() {
    if (!selectedShelter) return;
    setIsSubmitting(true);
    setError(null);

    const result = await actions.requestShelterJoin(selectedShelter.id);

    if (result.success) {
      completeJoinRequest({
        ownerName: selectedOwner?.name ?? "",
        shelterName: selectedShelter.name ?? "their shelter",
      });
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
      setStep("search");
    }
  }

  if (sentSummary) {
    return (
      <div className="w-full max-w-lg space-y-4 text-center">
        <div className="text-5xl">📬</div>
        <h2 className="font-bold text-xl">Request sent!</h2>
        <p className="text-base-content/60">
          We emailed <strong>{sentSummary.ownerName}</strong> to confirm your spot in{" "}
          <strong>{sentSummary.shelterName}</strong>. You're all set for now — your gate will stay open while they
          review.
        </p>
      </div>
    );
  }

  if (step === "confirm") {
    return (
      <div className="w-full max-w-lg space-y-6">
        <div>
          <h2 className="font-bold text-xl">Confirm your request</h2>
          <p className="mt-1 text-base-content/60">
            We'll email <strong>{selectedOwner?.name}</strong> to confirm your spot. They'll see your name and can
            approve or decline.
          </p>
        </div>

        <div className="card bg-base-200">
          <div className="card-body py-4">
            <p className="font-semibold">{selectedShelter?.name ?? "Unnamed shelter"}</p>
            <p className="text-base-content/60 text-sm">
              Owned by {selectedOwner?.name} · {selectedShelter?.shelterType}
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="flex gap-3">
          <Button
            type="button"
            variant="ghost"
            className="flex-1"
            onClick={() => setStep("search")}
            disabled={isSubmitting}
          >
            Back
          </Button>
          <Button type="button" variant="primary" className="flex-1" onClick={handleConfirm} disabled={isSubmitting}>
            {isSubmitting ? <span className="loading loading-spinner" /> : "Send request"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-lg space-y-6">
      <div>
        <h2 className="font-bold text-xl">Find your shelter</h2>
        <p className="mt-1 text-base-content/60">Search for the camper who owns the shelter you'll be staying in.</p>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <fieldset className="fieldset space-y-2">
        {selectedOwner ? (
          <div className="space-y-1">
            <span className="fieldset-legend">Shelter owner</span>
            <div className="flex items-center gap-2">
              <SelectedMemberTag
                member={selectedOwner}
                onRemove={() => {
                  setSelectedOwner(null);
                  setShelters([]);
                  setSelectedShelter(null);
                }}
              />
            </div>
          </div>
        ) : (
          <MemberSearchInput label="Shelter owner" placeholder="Search by name…" onSelect={handleOwnerSelect} />
        )}
      </fieldset>

      {selectedOwner && (
        <fieldset className="fieldset space-y-2">
          <span className="fieldset-legend">Select shelter</span>
          {isLoadingShelters && (
            <div className="flex items-center gap-2 text-base-content/60 text-sm">
              <span className="loading loading-spinner loading-xs" /> Loading shelters…
            </div>
          )}
          {!isLoadingShelters && shelters.length === 0 && (
            <p className="text-base-content/60 text-sm">{selectedOwner.name} has no shelters registered yet.</p>
          )}
          {!isLoadingShelters && shelters.length > 0 && (
            <div className="space-y-2">
              {shelters.map((s) => (
                <label
                  key={s.id}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-base-300 p-3 hover:bg-base-200"
                >
                  <input
                    type="radio"
                    name="shelter"
                    className="radio mt-0.5"
                    checked={selectedShelter?.id === s.id}
                    onChange={() => setSelectedShelter(s)}
                  />
                  <div>
                    <p className="font-medium">{s.name ?? "Unnamed shelter"}</p>
                    <p className="text-base-content/60 text-xs capitalize">{s.shelterType}</p>
                  </div>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}

      <div className="flex gap-3">
        <Button type="button" variant="ghost" className="flex-1" onClick={onBack}>
          Back
        </Button>
        <Button type="button" variant="primary" className="flex-1" disabled={!selectedShelter} onClick={handleSubmit}>
          Request to join
        </Button>
      </div>
    </div>
  );
}
