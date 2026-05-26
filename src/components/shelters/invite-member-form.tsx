"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors";
import { Button } from "@playaos/ui-kit";
import { Search, UserPlus } from "lucide-react";

export interface InviteMemberFormActions {
  invite: (shelterId: string, userId: string) => Promise<Result<void>>;
  searchMembers: (query: string) => Promise<Array<{ id: string; displayName: string }>>;
}

interface InviteMemberFormProps {
  shelterId: string;
  existingMemberIds: string[];
  actions: InviteMemberFormActions;
}

export function InviteMemberForm({ shelterId, existingMemberIds, actions }: InviteMemberFormProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ id: string; displayName: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  function handleSearch(value: string) {
    setQuery(value);
    setError(null);
    setSuccess(null);

    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (value.length < 2) {
      setResults([]);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      const members = await actions.searchMembers(value);
      // Filter out members already in the shelter
      setResults(members.filter((m) => !existingMemberIds.includes(m.id)));
      setLoading(false);
    }, 300);
  }

  async function handleInvite(userId: string, displayName: string) {
    setInviting(userId);
    setError(null);
    setSuccess(null);
    const result = await actions.invite(shelterId, userId);
    if (result.success) {
      setSuccess(`Invited ${displayName}`);
      setResults((prev) => prev.filter((r) => r.id !== userId));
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
          placeholder="Search members by name..."
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
        />
      </div>

      {loading && <p className="text-base-content/50 text-sm">Searching...</p>}

      {results.length > 0 && (
        <ul className="space-y-1">
          {results.map((member) => (
            <li key={member.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
              <span className="text-sm">{member.displayName}</span>
              <Button
                variant="primary"
                size="xs"
                className="gap-1"
                onClick={() => handleInvite(member.id, member.displayName)}
                loading={inviting === member.id}
                loadingLabel="Sending..."
              >
                <UserPlus className="h-3 w-3" />
                Invite
              </Button>
            </li>
          ))}
        </ul>
      )}

      {query.length >= 2 && !loading && results.length === 0 && (
        <p className="text-base-content/50 text-sm">No members found</p>
      )}

      {error && <p className="text-error text-sm">{error}</p>}
      {success && <p className="text-sm text-success">{success}</p>}
    </div>
  );
}
