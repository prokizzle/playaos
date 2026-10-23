"use client";

import { useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { Search, UserCheck, X } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface ApplicationReferrerOption {
  id: string;
  displayName: string;
}

export interface ApplicationReferrerCardActions {
  searchReferrers: (query: string, excludeUserId?: string | null) => Promise<ApplicationReferrerOption[]>;
  updateReferrer: (applicationId: string, referrerUserId: string | null) => Promise<Result<void>>;
}

interface ApplicationReferrerCardProps {
  applicationId: string;
  applicantUserId: string | null;
  initialReferrer: ApplicationReferrerOption | null;
  actions: ApplicationReferrerCardActions;
}

export function ApplicationReferrerCard({
  applicationId,
  applicantUserId,
  initialReferrer,
  actions,
}: ApplicationReferrerCardProps) {
  const router = useRouter();
  const [referrer, setReferrer] = useState<ApplicationReferrerOption | null>(initialReferrer);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ApplicationReferrerOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReferrer(initialReferrer);
  }, [initialReferrer]);

  useEffect(() => {
    const controller = new AbortController();

    const search = async () => {
      if (searchQuery.trim().length < 2) {
        setSearchResults([]);
        setIsSearching(false);
        return;
      }

      setIsSearching(true);
      try {
        const results = await actions.searchReferrers(searchQuery, applicantUserId);
        if (!controller.signal.aborted) {
          setSearchResults(results);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          logError(err, { action: "application-referrer-card.search" });
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    };

    const debounce = setTimeout(search, 300);
    return () => {
      controller.abort();
      clearTimeout(debounce);
    };
  }, [searchQuery, actions, applicantUserId]);

  async function saveReferrer(next: ApplicationReferrerOption | null) {
    const previous = referrer;
    setReferrer(next);
    setSearchQuery("");
    setSearchResults([]);
    setError(null);
    setIsSaving(true);
    try {
      const result = await actions.updateReferrer(applicationId, next?.id ?? null);
      if (!result.success) {
        setReferrer(previous);
        setError(result.error ?? "Failed to update referrer");
        return;
      }
      router.refresh();
    } catch (err) {
      logError(err, { action: "application-referrer-card.save", extra: { applicationId } });
      setReferrer(previous);
      setError("Failed to update referrer");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-base-content text-lg">Referred By</h2>
      </div>
      <div className="card-body space-y-3">
        <p className="text-base-content/60 text-sm">Link this applicant to the camp member who referred them.</p>

        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}

        {referrer ? (
          <div className="flex items-center gap-2">
            <span className="badge badge-success badge-lg gap-1">
              <UserCheck className="h-3.5 w-3.5" aria-hidden />
              {referrer.displayName}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-circle"
              aria-label={`Clear referrer ${referrer.displayName}`}
              disabled={isSaving}
              onClick={() => void saveReferrer(null)}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
            {isSaving && <span className="loading loading-spinner loading-xs" />}
          </div>
        ) : (
          <div className="space-y-2">
            <label className="input input-bordered flex w-full items-center gap-2">
              <Search className="h-4 w-4 text-base-content/60" aria-hidden />
              <input
                type="text"
                placeholder="Search members…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="grow bg-transparent"
                aria-label="Search members to set as referrer"
                disabled={isSaving}
              />
              {(isSearching || isSaving) && <span className="loading loading-spinner loading-xs" />}
            </label>

            {searchResults.length > 0 && (
              <ul className="menu w-full rounded-box border border-base-300 bg-base-100">
                {searchResults.map((result) => (
                  <li key={result.id}>
                    <button type="button" disabled={isSaving} onClick={() => void saveReferrer(result)}>
                      {result.displayName}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {searchQuery.trim().length >= 2 && !isSearching && searchResults.length === 0 && (
              <p role="status" className="text-base-content/50 text-sm">
                No members match
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
