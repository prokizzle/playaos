"use client";

import { useEffect, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors";
import { Button } from "@playaos/ui-kit";
import { Search, UserPlus } from "lucide-react";

import { formatCandidateLabel, type InviteCandidate, matchesInviteQuery } from "./invite-candidate-match";

export interface InviteMemberFormActions {
  invite: (shelterId: string, userId: string) => Promise<Result<void>>;
  /** Bounded candidate set (attending members, minus owner/already-assigned) — fetched once. */
  getCandidates: (shelterId: string) => Promise<InviteCandidate[]>;
}

interface InviteMemberFormProps {
  shelterId: string;
  actions: InviteMemberFormActions;
}

function initials(candidate: Pick<InviteCandidate, "firstName" | "lastName">): string {
  const value = `${candidate.firstName.charAt(0)}${candidate.lastName.charAt(0)}`.toUpperCase();
  return value || "?";
}

export function InviteMemberForm({ shelterId, actions }: InviteMemberFormProps) {
  const [candidates, setCandidates] = useState<InviteCandidate[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [inviting, setInviting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: fetch the candidate set once on mount
  useEffect(() => {
    let cancelled = false;
    actions
      .getCandidates(shelterId)
      .then((result) => {
        if (!cancelled) {
          setCandidates(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Couldn't load members. Try again.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const results = query.trim().length >= 2 ? candidates.filter((c) => matchesInviteQuery(c, query)) : [];

  async function handleInvite(userId: string, label: string) {
    setInviting(userId);
    setError(null);
    setSuccess(null);
    const result = await actions.invite(shelterId, userId);
    if (result.success) {
      setSuccess(`Invited ${label}`);
      setCandidates((prev) => prev.filter((c) => c.id !== userId));
    } else {
      setError(result.error);
    }
    setInviting(null);
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-base-content/40" />
        <input
          type="text"
          className="input input-bordered w-full pl-9"
          placeholder={loading ? "Loading members..." : "Search members by name..."}
          value={query}
          disabled={loading}
          onChange={(e) => {
            setQuery(e.target.value);
            setError(null);
            setSuccess(null);
          }}
        />
      </div>

      {results.length > 0 && (
        <ul className="space-y-1">
          {results.map((candidate) => {
            const label = formatCandidateLabel(candidate);
            return (
              <li key={candidate.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
                <span className="flex items-center gap-2 text-sm">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-base-300 font-medium text-xs">
                    {initials(candidate)}
                  </span>
                  {label}
                </span>
                <Button
                  variant="primary"
                  size="xs"
                  className="gap-1"
                  onClick={() => handleInvite(candidate.id, label)}
                  loading={inviting === candidate.id}
                  loadingLabel="Sending..."
                >
                  <UserPlus className="h-3 w-3" />
                  Invite
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {query.trim().length >= 2 && results.length === 0 && (
        <p role="status" className="text-base-content/50 text-sm">
          No members found
        </p>
      )}

      {error && <p className="text-error text-sm">{error}</p>}
      {success && <p className="text-sm text-success">{success}</p>}
    </div>
  );
}
