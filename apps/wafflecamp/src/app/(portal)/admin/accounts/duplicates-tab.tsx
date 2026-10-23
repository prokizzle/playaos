"use client";

import { useState, useTransition } from "react";

import { EmptyState } from "@/components/empty-state";
import type { Result } from "@/lib/errors/result";

import type { AccountProfile, DuplicateGroup } from "./actions";
import { MergeWizard } from "./merge-wizard";

const ROLE_COLORS: Record<string, string> = {
  admin: "badge-primary",
  member: "badge-secondary",
  applicant: "badge-ghost",
};

const STATUS_COLORS: Record<string, string> = {
  active: "badge-success",
  approved: "badge-info",
  registered: "badge-warning",
  inactive: "badge-ghost",
};

function pairKey(group: DuplicateGroup): string {
  return group.profiles
    .map((p) => p.id)
    .sort()
    .join(":");
}

function ProfileCard({ profile }: { profile: AccountProfile }) {
  return (
    <div className="space-y-2 rounded-lg border border-base-300 bg-base-100 p-4">
      <div className="font-semibold">
        {profile.firstName} {profile.lastName}
      </div>
      <div className="text-base-content/60 text-sm">{profile.email}</div>
      <div className="flex flex-wrap gap-1">
        <span className={`badge badge-sm ${STATUS_COLORS[profile.status] ?? ""}`}>{profile.status}</span>
        <span className={`badge badge-sm ${ROLE_COLORS[profile.role] ?? ""}`}>{profile.role}</span>
      </div>
      <div className="space-y-1 text-base-content/50 text-xs">
        <div>Provider: {profile.provider ?? "email"}</div>
        <div>Last sign-in: {profile.lastSignIn ? new Date(profile.lastSignIn).toLocaleDateString() : "Never"}</div>
        <div>Created: {new Date(profile.createdAt).toLocaleDateString()}</div>
        {profile.campYearCount > 0 && <div>Camp years: {profile.campYearCount}</div>}
        {profile.applicationCount > 0 && <div>Applications: {profile.applicationCount}</div>}
      </div>
    </div>
  );
}

export interface DuplicatesTabActions {
  dismissDuplicate: (idA: string, idB: string) => Promise<Result<void>>;
  mergeAccounts: (primaryId: string, duplicateId: string) => Promise<Result<void>>;
}

interface DuplicatesTabProps {
  groups: DuplicateGroup[];
  actions: DuplicatesTabActions;
}

export function DuplicatesTab({ groups, actions }: DuplicatesTabProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [mergeTarget, setMergeTarget] = useState<DuplicateGroup | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleGroups = groups.filter((g) => !dismissed.has(pairKey(g)));

  function handleDismiss(group: DuplicateGroup) {
    const key = pairKey(group);
    const [a, b] = group.profiles;

    startTransition(async () => {
      const result = await actions.dismissDuplicate(a.id, b.id);
      if (!result.success) {
        alert(`Error: ${result.error}`);
        return;
      }
      setDismissed((prev) => new Set([...prev, key]));
    });
  }

  if (visibleGroups.length === 0) {
    return <EmptyState emoji="✅" title="All clear — no duplicate accounts detected" />;
  }

  return (
    <div className="space-y-4">
      {visibleGroups.map((group) => {
        const key = pairKey(group);
        return (
          <div key={key} className="space-y-3 rounded-lg border border-base-300 bg-base-200/50 p-4">
            <div className="flex items-center gap-2">
              <span className="badge badge-error badge-sm">{group.confidence} confidence</span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {group.profiles.map((profile) => (
                <ProfileCard key={profile.id} profile={profile} />
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isPending}
                onClick={() => handleDismiss(group)}
              >
                Dismiss
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setMergeTarget(group)}>
                Merge Accounts
              </button>
            </div>
          </div>
        );
      })}

      {mergeTarget && (
        <MergeWizard
          group={mergeTarget}
          onClose={() => setMergeTarget(null)}
          actions={{ mergeAccounts: actions.mergeAccounts }}
        />
      )}
    </div>
  );
}
