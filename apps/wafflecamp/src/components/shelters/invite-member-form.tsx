"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions } from "@headlessui/react";
import { Search, UserPlus } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import type { Result } from "@/lib/errors";
import { type ShelterInviteCandidate, searchInviteCandidates } from "@/lib/shelters/invite-candidates";

export interface InviteMemberFormActions {
  invite: (shelterId: string, userId: string) => Promise<Result<void>>;
  listCandidates: (shelterId: string) => Promise<Result<ShelterInviteCandidate[]>>;
}

interface InviteMemberFormProps {
  shelterId: string;
  existingMemberIds: string[];
  actions: InviteMemberFormActions;
}

/**
 * Autocomplete picker for inviting a member to a shelter.
 *
 * The eligible set — members attending camp this year, minus anyone already in
 * the shelter — is fetched once and searched locally, so typing never waits on
 * the network.
 */
export function InviteMemberForm({ shelterId, existingMemberIds, actions }: InviteMemberFormProps) {
  const [candidates, setCandidates] = useState<readonly ShelterInviteCandidate[]>([]);
  const [query, setQuery] = useState("");
  const [invitedIds, setInvitedIds] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [inviting, setInviting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // Bumped after each invite. The combobox never retains a selected value, so
  // remounting it is the reliable way to clear the text Headless UI holds in
  // the input.
  const [comboboxKey, setComboboxKey] = useState(0);

  const { invite, listCandidates } = actions;

  // biome-ignore lint/correctness/useExhaustiveDependencies: loadAttempt is the retry trigger — it re-runs the fetch rather than being read by it.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    // Clear the previous attempt's message too, or a successful retry leaves a
    // stale alert sitting above a working list.
    setError(null);

    listCandidates(shelterId)
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setCandidates(result.data);
        } else {
          setError(result.error);
          setLoadFailed(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setError("Could not load members to invite");
        setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shelterId, listCandidates, loadAttempt]);

  const available = useMemo(
    () =>
      candidates.filter((candidate) => !existingMemberIds.includes(candidate.id) && !invitedIds.includes(candidate.id)),
    [candidates, existingMemberIds, invitedIds],
  );

  const results = useMemo(() => searchInviteCandidates(available, query), [available, query]);

  const handleInvite = useCallback(
    async (candidate: ShelterInviteCandidate) => {
      setInviting(candidate.id);
      setError(null);
      setSuccess(null);

      const result = await invite(shelterId, candidate.id);

      if (result.success) {
        setInvitedIds((current) => [...current, candidate.id]);
        setSuccess(`Invited ${candidate.displayName}`);
      } else {
        setError(result.error);
      }

      setQuery("");
      setComboboxKey((key) => key + 1);
      setInviting(null);
    },
    [invite, shelterId],
  );

  const isBusy = inviting !== null;
  const nobodyToInvite = !loading && !loadFailed && available.length === 0;

  function emptyMessage(): string {
    if (loading) return "Loading members…";
    if (loadFailed) return "Members could not be loaded";
    if (query.trim()) return "No attending members match";
    return "No members available to invite";
  }

  return (
    <div className="space-y-3">
      <Combobox
        key={comboboxKey}
        immediate
        value={null}
        onChange={(candidate: ShelterInviteCandidate | null) => {
          if (candidate) void handleInvite(candidate);
        }}
        onClose={() => setQuery("")}
        // Deliberately not disabled while loading: a disabled input cannot take
        // the autofocus below, and the query typed during the fetch still applies
        // once the candidates land.
        disabled={isBusy || nobodyToInvite}
      >
        {({ open }) => (
          <>
            <div className="relative">
              <Search
                className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-base-content/40"
                aria-hidden="true"
              />
              <ComboboxInput
                className="input input-bordered w-full pl-9"
                placeholder={loading ? "Loading members…" : "Search attending members…"}
                aria-label="Search attending members to invite"
                autoFocus
                // No candidate is ever retained as the value, so the input's
                // resting text is empty — Headless UI uses this to clear the
                // field when the list closes, matching the `onClose` reset.
                displayValue={() => ""}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setError(null);
                  setSuccess(null);
                }}
              />
            </div>

            {results.length > 0 && (
              <ComboboxOptions
                as="ul"
                // Headless UI's default modal behaviour scroll-locks the page and
                // marks every sibling inert — including this panel's own close
                // button — which is wrong for an inline suggestion list.
                modal={false}
                className="mt-1 max-h-64 w-full space-y-1 overflow-y-auto rounded-box border border-base-300 bg-base-100 p-1 shadow"
              >
                {results.map((candidate) => (
                  <ComboboxOption
                    key={candidate.id}
                    as="li"
                    value={candidate}
                    className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 data-[focus]:bg-base-200"
                  >
                    <Avatar
                      name={candidate.displayName}
                      photoUrl={candidate.photoUrl}
                      gravatarUrl={candidate.gravatarUrl}
                      size="sm"
                    />
                    <span className="flex-1 truncate text-sm">{candidate.displayName}</span>
                    <UserPlus className="h-4 w-4 shrink-0 text-base-content/40" aria-hidden="true" />
                  </ComboboxOption>
                ))}
              </ComboboxOptions>
            )}

            {/* Kept mounted so screen readers announce the text when it appears.
                The empty state lives outside the listbox: a plain <li> there is
                not a role the listbox is allowed to own. */}
            <p role="status" className="px-1 py-2 text-base-content/50 text-sm empty:hidden">
              {open && results.length === 0 ? emptyMessage() : ""}
            </p>
          </>
        )}
      </Combobox>

      {isBusy && <p className="text-base-content/50 text-sm">Sending invitation…</p>}
      {nobodyToInvite && (
        <p className="text-base-content/50 text-sm">No attending members are available to invite right now.</p>
      )}

      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
      {loadFailed && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => setLoadAttempt((attempt) => attempt + 1)}
          disabled={loading}
        >
          Try again
        </button>
      )}
      {success && (
        <p role="status" className="text-sm text-success">
          {success}
        </p>
      )}
    </div>
  );
}
