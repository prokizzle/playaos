"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { DuplicateGroup, DuplicateProfile } from "./detect-duplicates";
import { dismissDuplicate } from "./dismiss-duplicate";
import { mergeAccounts } from "./merge-accounts";
import { MergeWizard } from "./merge-wizard";

interface DuplicatesTabProps {
  groups: DuplicateGroup[];
}

export function DuplicatesTab({ groups }: DuplicatesTabProps) {
  if (groups.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-base-content/60 text-sm">
        No duplicate profiles detected.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-base-content/60 text-sm">
        {groups.length} duplicate {groups.length === 1 ? "group" : "groups"} found. Review and dismiss pairs that are
        known to be different people.
      </p>
      {groups.map((group) => (
        <DuplicateGroupCard key={group.normalizedName} group={group} />
      ))}
    </div>
  );
}

function DuplicateGroupCard({ group }: { group: DuplicateGroup }) {
  const router = useRouter();
  const [dismissing, setDismissing] = useState(false);
  const [dismissError, setDismissError] = useState<string | null>(null);

  // For 2-profile groups show a single Dismiss button. For 3+, show an informational message only.
  const canDismissAll = group.profiles.length === 2;

  async function handleDismissAll() {
    if (!canDismissAll) return;
    setDismissing(true);
    setDismissError(null);
    try {
      await dismissDuplicate(group.profiles[0].id, group.profiles[1].id);
      router.refresh();
    } catch {
      setDismissError("Failed to dismiss. Please try again.");
    } finally {
      setDismissing(false);
    }
  }

  return (
    <div className="rounded-lg border bg-base-100 p-4">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-medium capitalize">{group.normalizedName}</h3>
        <div className="flex gap-2">
          {canDismissAll && <MergeWizard profiles={group.profiles} actions={{ mergeAccounts }} />}
          {canDismissAll && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleDismissAll} disabled={dismissing}>
              {dismissing ? <span className="loading loading-spinner loading-xs" /> : null}
              Not duplicates
            </button>
          )}
        </div>
      </div>
      {dismissError && <p className="mb-3 text-error text-sm">{dismissError}</p>}
      {group.profiles.length > 2 && (
        <p className="mb-3 text-base-content/60 text-sm">
          This group has {group.profiles.length} profiles. Use the Merge Wizard to resolve pairs individually.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {group.profiles.map((profile) => (
          <ProfileCard key={profile.id} profile={profile} />
        ))}
      </div>
    </div>
  );
}

function ProfileCard({ profile }: { profile: DuplicateProfile }) {
  const isSignedIn = profile.clerkUserId !== null;
  const yearsDisplay = profile.campYears.length > 0 ? profile.campYears.join(", ") : "—";

  return (
    <div className="rounded-md border bg-base-200/50 p-3 text-sm">
      <div className="mb-2 font-medium">
        {profile.firstName} {profile.lastName}
      </div>
      <dl className="space-y-1 text-base-content/70">
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Email</dt>
          <dd className="truncate">{profile.email}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Status</dt>
          <dd>
            <span className="badge badge-ghost badge-sm capitalize">{profile.status ?? "—"}</span>
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Role</dt>
          <dd>
            <span className="badge badge-ghost badge-sm capitalize">{profile.role ?? "—"}</span>
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Auth</dt>
          <dd>
            {isSignedIn ? (
              <span className="badge badge-success badge-sm">Signed in</span>
            ) : (
              <span className="badge badge-ghost badge-sm">Never signed in</span>
            )}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Apps</dt>
          <dd>{profile.applicationCount}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Years</dt>
          <dd>{yearsDisplay}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Created</dt>
          <dd>{profile.createdAt ? new Date(profile.createdAt).toLocaleDateString("en-US") : "—"}</dd>
        </div>
      </dl>
    </div>
  );
}
