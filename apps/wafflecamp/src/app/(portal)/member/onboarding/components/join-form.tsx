"use client";

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Loader2 } from "lucide-react";

import { formatOccupantCount } from "../shelter-wizard.selectors";
import type { JoinFormProps, ShelterSearchResult } from "../shelter-wizard.types";

export function JoinForm({ actions, onBack }: JoinFormProps): JSX.Element {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ShelterSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDoneSubmitting, setIsDoneSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successOwnerName, setSuccessOwnerName] = useState<string | null>(null);

  function handleSearch(q: string) {
    setQuery(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const found = await actions.searchShelters(q);
        setResults(found);
      } catch {
        setError("Search failed. Please try again.");
        setResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  async function handleRequestJoin(shelter: ShelterSearchResult) {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.requestJoinShelter(shelter.id);
    if (result.success) {
      setSuccessOwnerName(shelter.owner_name ?? "The shelter owner");
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  async function handleDone() {
    setIsDoneSubmitting(true);
    const result = await actions.markShelterWizardDone();
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong.");
      setIsDoneSubmitting(false);
    }
  }

  if (successOwnerName !== null) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <div className="w-full max-w-md space-y-6 text-center">
          <div className="alert alert-success">
            <span>
              Request sent! <strong>{successOwnerName}</strong> will receive an email to confirm.
            </span>
          </div>
          <p className="text-base-content/60 text-sm">
            Your shelter wizard is marked as done. You can update your shelter from your profile once confirmed.
          </p>
          <button type="button" onClick={handleDone} disabled={isDoneSubmitting} className="btn btn-primary w-full">
            {isDoneSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Done"
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6">
        <div>
          <button type="button" onClick={onBack} disabled={isSubmitting} className="btn btn-ghost btn-sm mb-4">
            ← Back
          </button>
          <h1 className="font-bold text-2xl">Join a Shelter</h1>
          <p className="mt-2 text-base-content/60">Search for an existing shelter to request to join.</p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="shelter-search">
            Search shelters by name
          </label>
          <input
            id="shelter-search"
            type="text"
            className="input input-bordered w-full"
            placeholder="e.g. Camp Comfy"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            disabled={isSubmitting}
          />
        </fieldset>

        {isSearching && <p className="text-base-content/50 text-sm">Searching…</p>}

        {results.length > 0 && (
          <ul className="space-y-2">
            {results.map((shelter) => (
              <li key={shelter.id} className="flex items-center justify-between rounded-box bg-base-200 p-3">
                <div>
                  <p className="font-semibold">{shelter.name}</p>
                  <p className="text-base-content/60 text-sm capitalize">
                    {shelter.shelter_type}
                    {shelter.owner_name && ` · ${shelter.owner_name}`}
                    {` · ${formatOccupantCount(shelter.current_occupants)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRequestJoin(shelter)}
                  disabled={isSubmitting}
                  className="btn btn-primary btn-sm"
                >
                  Request to Join
                </button>
              </li>
            ))}
          </ul>
        )}

        {!isSearching && query.trim() && results.length === 0 && (
          <p className="text-base-content/50 text-sm">No shelters found. Try a different name.</p>
        )}
      </div>
    </div>
  );
}
