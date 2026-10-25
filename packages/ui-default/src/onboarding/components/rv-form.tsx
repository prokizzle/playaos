"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Loader2, X } from "lucide-react";

import { useOnboardingNavigation as useRouter } from "../flow-context";
import { useMemberSearch } from "../hooks/use-member-search";
import {
  buildPendingRequestSummary,
  buildRvShelterPayload,
  computeAvailableMateSearchResults,
  deriveRvPayerDescription,
} from "../shelter-wizard.selectors";
import type { MemberSearchResult, PendingPayerRequest, RvFormProps, RvStep } from "../shelter-wizard.types";
import { PendingRequestsConfirmation } from "./pending-requests-confirmation";
import { ShareListingScreen } from "./share-listing-screen";
import { ShelterNameInput } from "./shelter-name-input";

export function RvForm({ actions, onBack, firstName }: RvFormProps): JSX.Element {
  const router = useRouter();
  const [rvStep, setRvStep] = useState<RvStep>("payer");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [rvPayerIsSelf, setRvPayerIsSelf] = useState<boolean | null>(null);
  const [rvDuesPayer, setRvDuesPayer] = useState<MemberSearchResult | null>(null);
  const [showPayerSearch, setShowPayerSearch] = useState(false);
  const [payerRequestSuccess, setPayerRequestSuccess] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [rvLengthFt, setRvLengthFt] = useState<number>(20);
  const [rvAmperage, setRvAmperage] = useState<30 | 50>(30);
  const [maxOccupants, setMaxOccupants] = useState<number>(1);
  const [hasSpaceForOthers, setHasSpaceForOthers] = useState(false);
  const [askingPrice, setAskingPrice] = useState<number | null>(null);
  const [savedShelter, setSavedShelter] = useState<{ shareUrl: string | null; shelterId: string } | null>(null);
  const shareUrl = savedShelter?.shareUrl ?? null;
  const [mates, setMates] = useState<MemberSearchResult[]>([]);

  const [pendingRequests, setPendingRequests] = useState<PendingPayerRequest[]>([]);
  const [pendingConfirmation, setPendingConfirmation] = useState<{ shelterId: string } | null>(null);

  const payerSearch = useMemberSearch(actions.searchMembers);
  const mateSearch = useMemberSearch(actions.searchMembers);

  async function handlePayerSelect(member: MemberSearchResult) {
    if (isSubmitting) return;

    setRvDuesPayer(member);
    setRvPayerIsSelf(false);
    payerSearch.setQuery("");
    payerSearch.setResults([]);
    setShowPayerSearch(false);

    setIsSubmitting(true);
    setError(null);

    const result = await actions.requestPayerShelter(member.id);
    if (!result.success) {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
      return;
    }

    if (result.data.existingShelterId) {
      const joinResult = await actions.requestJoinShelter(result.data.existingShelterId);
      if (joinResult.success) {
        setPayerRequestSuccess(member.name);
      } else {
        setError(joinResult.error ?? "Something went wrong. Please try again.");
      }
      setIsSubmitting(false);
      return;
    }

    setPayerRequestSuccess(member.name);
    setIsSubmitting(false);
  }

  async function handlePayerSelf() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const requests = await actions.getPendingPayerRequests();
      setPendingRequests(requests);
      setRvPayerIsSelf(true);
      setRvDuesPayer(null);
      setRvStep("details");
    } catch {
      setError("Could not load pending requests. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSomeoneElse() {
    setShowPayerSearch(true);
  }

  function handleMateSelect(member: MemberSearchResult) {
    if (!mates.some((m) => m.id === member.id)) {
      setMates((prev) => [...prev, member]);
    }
    mateSearch.setQuery("");
    mateSearch.setResults([]);
  }

  function handleMateRemove(id: string) {
    setMates((prev) => prev.filter((m) => m.id !== id));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await actions.createRvShelterAndMarkWizardDone(
        buildRvShelterPayload({
          name,
          rvLengthFt,
          rvAmperage,
          maxOccupants,
          rvPayerIsSelf,
          rvDuesPayerId: rvDuesPayer?.id ?? null,
          mateIds: mates.map((mate) => mate.id),
          hasSpaceForOthers,
          askingPrice,
        }),
      );
      if (result.success) {
        setSavedShelter(result.data);
        if (pendingRequests.length > 0) setPendingConfirmation({ shelterId: result.data.shelterId });
        else if (!result.data.shareUrl) await router.refresh();
      } else setError(result.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Shelter progress could not be refreshed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (pendingConfirmation) {
    return (
      <PendingRequestsConfirmation
        requests={pendingRequests}
        shelterId={pendingConfirmation.shelterId}
        onComplete={async () => {
          setPendingConfirmation(null);
          if (!shareUrl) await router.refresh();
        }}
        resolvePendingPayerRequests={actions.resolvePendingPayerRequests}
      />
    );
  }

  if (savedShelter) {
    return <ShareListingScreen shareUrl={shareUrl} onContinue={router.refresh} error={error} />;
  }

  if (payerRequestSuccess !== null) {
    return (
      <div className="flex items-center justify-center">
        <div className="w-full max-w-md space-y-6 text-center">
          <div className="alert alert-success">
            <span>
              Request sent! <strong>{payerRequestSuccess}</strong> will receive an email to set up their RV.
            </span>
          </div>
          <p className="text-base-content/60 text-sm">
            You&apos;ll be added to their shelter once they&apos;ve created it and confirmed your request.
          </p>
          <button type="button" onClick={() => router.refresh()} className="btn btn-primary w-full">
            Done
          </button>
        </div>
      </div>
    );
  }

  if (rvStep === "payer") {
    return (
      <div className="flex items-center justify-center">
        <div className="w-full max-w-md space-y-6">
          <div>
            <button type="button" onClick={onBack} className="btn btn-ghost btn-sm mb-4">
              ← Back
            </button>
            <h1 className="font-bold text-2xl">Who is paying the RV fees?</h1>
            <p className="mt-2 text-base-content/60">
              RV fees are charged to one person. You settle up with your crew outside the app.
            </p>
          </div>

          {error && (
            <div className="alert alert-error">
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handlePayerSelf}
              disabled={isSubmitting}
              className="btn btn-outline btn-lg w-full"
            >
              I'm paying
            </button>

            {!showPayerSearch ? (
              <button
                type="button"
                onClick={handleSomeoneElse}
                disabled={isSubmitting}
                className="btn btn-outline btn-lg w-full"
              >
                Someone else is paying
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-base-content/60 text-sm">Search for the person paying RV fees:</p>
                <input
                  type="text"
                  className="input input-bordered w-full"
                  placeholder="Search by name…"
                  value={payerSearch.query}
                  onChange={(e) => payerSearch.search(e.target.value)}
                />
                {payerSearch.isSearching && <p className="text-base-content/50 text-sm">Searching…</p>}
                {payerSearch.searchError && <p className="text-error text-sm">{payerSearch.searchError}</p>}
                {payerSearch.results.length > 0 && (
                  <ul className="menu w-full rounded-box bg-base-200">
                    {payerSearch.results.map((member) => (
                      <li key={member.id}>
                        <button type="button" onClick={() => handlePayerSelect(member)}>
                          {member.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <div>
          <button
            type="button"
            onClick={() => setRvStep("payer")}
            disabled={isSubmitting}
            className="btn btn-ghost btn-sm mb-4"
          >
            ← Back
          </button>
          <h1 className="font-bold text-2xl">Your RV or Trailer</h1>
          <p className="mt-2 text-base-content/60">
            {deriveRvPayerDescription(rvPayerIsSelf, rvDuesPayer?.name ?? null)}
          </p>
        </div>

        {pendingRequests.length > 0 && (
          <div className="alert alert-info">
            <span>{buildPendingRequestSummary(pendingRequests.map((request) => request.name))}</span>
          </div>
        )}

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <ShelterNameInput
            generateName={actions.generateShelterName}
            id="rv-name"
            value={name}
            onChange={setName}
            shelterType="rv"
            firstName={firstName}
            disabled={isSubmitting}
          />

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="rv-length">
              RV length (feet)
            </label>
            <input
              id="rv-length"
              type="number"
              className="input input-bordered w-full"
              min={10}
              max={50}
              value={rvLengthFt}
              onChange={(e) => setRvLengthFt(Math.max(10, parseInt(e.target.value, 10) || 10))}
              disabled={isSubmitting}
              required
            />
          </fieldset>

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Power</legend>
            <div className="flex gap-6">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  className="radio"
                  name="rv-amperage"
                  value="30"
                  checked={rvAmperage === 30}
                  onChange={() => setRvAmperage(30)}
                  disabled={isSubmitting}
                />
                <span>30A</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  className="radio"
                  name="rv-amperage"
                  value="50"
                  checked={rvAmperage === 50}
                  onChange={() => setRvAmperage(50)}
                  disabled={isSubmitting}
                />
                <span>50A</span>
              </label>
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
              value={maxOccupants}
              onChange={(e) => setMaxOccupants(Math.max(1, parseInt(e.target.value, 10) || 1))}
              disabled={isSubmitting}
              required
            />
          </fieldset>

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Add RV mates (optional)</legend>
            {mates.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {mates.map((mate) => (
                  <span key={mate.id} className="badge badge-outline gap-1">
                    {mate.name}
                    <button
                      type="button"
                      aria-label={`Remove ${mate.name}`}
                      onClick={() => handleMateRemove(mate.id)}
                      disabled={isSubmitting}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <input
              type="text"
              className="input input-bordered w-full"
              placeholder="Search by name…"
              value={mateSearch.query}
              onChange={(e) => mateSearch.search(e.target.value)}
              disabled={isSubmitting}
            />
            {mateSearch.isSearching && <p className="mt-1 text-base-content/50 text-sm">Searching…</p>}
            {mateSearch.searchError && <p className="mt-1 text-error text-sm">{mateSearch.searchError}</p>}
            {mateSearch.results.length > 0 && (
              <ul className="menu mt-1 w-full rounded-box bg-base-200">
                {computeAvailableMateSearchResults(mateSearch.results, mates).map((member) => (
                  <li key={member.id}>
                    <button type="button" onClick={() => handleMateSelect(member)}>
                      {member.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>

          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="checkbox"
              checked={hasSpaceForOthers}
              onChange={(e) => setHasSpaceForOthers(e.target.checked)}
              disabled={isSubmitting}
            />
            <span className="text-sm">I have space available for others</span>
          </label>

          {hasSpaceForOthers && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="rv-asking-price">
                Asking price (optional)
              </label>
              <input
                id="rv-asking-price"
                type="number"
                className="input input-bordered w-full"
                placeholder="Leave blank to share freely"
                min={0}
                value={askingPrice ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  setAskingPrice(val === "" ? null : Math.max(0, parseFloat(val) || 0));
                }}
                disabled={isSubmitting}
              />
            </fieldset>
          )}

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
