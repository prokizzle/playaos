"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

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
        known to be different people. Fuzzy matches (similar names) are labeled with their edit distance, and profiles
        that share an email under different names are labeled Same email.
      </p>
      {groups.map((group) => (
        <DuplicateGroupCard
          key={group.profiles
            .map((p) => p.id)
            .sort((a, b) => a.localeCompare(b))
            .join(":")}
          group={group}
        />
      ))}
    </div>
  );
}

function DuplicateGroupCard({ group }: { group: DuplicateGroup }) {
  const router = useRouter();
  const [dismissing, setDismissing] = useState(false);
  const [dismissingPair, setDismissingPair] = useState<string | null>(null);
  const [dismissError, setDismissError] = useState<string | null>(null);

  // For larger groups, expose pairwise actions to avoid merging or dismissing the wrong profile.
  const canDismissAll = group.profiles.length === 2;
  const pairs = getProfilePairs(group.profiles);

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

  async function handleDismissPair(profileA: DuplicateProfile, profileB: DuplicateProfile) {
    const pairKey = getPairKey(profileA, profileB);
    setDismissingPair(pairKey);
    setDismissError(null);
    try {
      await dismissDuplicate(profileA.id, profileB.id);
      router.refresh();
    } catch {
      setDismissError("Failed to dismiss. Please try again.");
    } finally {
      setDismissingPair(null);
    }
  }

  return (
    <div className="rounded-lg border bg-base-100 p-4">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className={group.matchedBy === "email" ? "font-medium" : "font-medium capitalize"}>
            {group.normalizedName}
          </h3>
          {group.matchedBy === "email" && (
            <span className="badge badge-info badge-sm" title="Same email under different names">
              Same email
            </span>
          )}
          {group.distance > 0 && (
            <span className="badge badge-warning badge-sm" title="Fuzzy match — similar but not identical names">
              ~{group.distance}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {canDismissAll && <MergeWizard profiles={group.profiles} actions={{ mergeAccounts }} />}
          {canDismissAll && (
            <Button variant="ghost" size="sm" loading={dismissing} onClick={handleDismissAll}>
              {dismissing ? <span className="loading loading-spinner loading-xs" /> : null}
              Not duplicates
            </Button>
          )}
        </div>
      </div>
      {dismissError && <p className="mb-3 text-error text-sm">{dismissError}</p>}
      {group.profiles.length > 2 && (
        <p className="mb-3 text-base-content/60 text-sm">
          This group has {group.profiles.length} profiles. Resolve matching pairs individually below.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {group.profiles.map((profile) => (
          <ProfileCard key={profile.id} profile={profile} />
        ))}
      </div>
      {group.profiles.length > 2 && (
        <div className="mt-4 rounded-md border bg-base-200/40 p-3">
          <h4 className="mb-2 font-medium text-sm">Pair actions</h4>
          <div className="space-y-2">
            {pairs.map(([profileA, profileB]) => {
              const pairKey = getPairKey(profileA, profileB);
              return (
                <div
                  key={pairKey}
                  className="flex flex-wrap items-center justify-between gap-2 rounded bg-base-100 p-2"
                >
                  <span className="text-base-content/70 text-xs">
                    {pairLabel(profileA)} <span className="text-base-content/30">&lt;-&gt;</span> {pairLabel(profileB)}
                  </span>
                  <div className="flex gap-2">
                    <MergeWizard profiles={[profileA, profileB]} actions={{ mergeAccounts }} />
                    <Button
                      variant="ghost"
                      size="xs"
                      loading={dismissingPair === pairKey}
                      onClick={() => handleDismissPair(profileA, profileB)}
                    >
                      {dismissingPair === pairKey ? <span className="loading loading-spinner loading-xs" /> : null}
                      Not duplicates
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function getProfilePairs(profiles: DuplicateProfile[]): [DuplicateProfile, DuplicateProfile][] {
  const pairs: [DuplicateProfile, DuplicateProfile][] = [];
  profiles.forEach((profileA, index) => {
    profiles.slice(index + 1).forEach((profileB) => {
      pairs.push([profileA, profileB]);
    });
  });
  return pairs;
}

/**
 * One side of a pair action: the name, then the email. In a same-email group every email is the
 * same, so the name is what tells the pairs apart (playa-0i3qp.11.77).
 */
function pairLabel(profile: DuplicateProfile): string {
  const name = `${profile.firstName} ${profile.lastName}`.trim();
  const email = profile.email ?? "No email";
  return name ? `${name} (${email})` : email;
}

function getPairKey(profileA: DuplicateProfile, profileB: DuplicateProfile): string {
  return [profileA.id, profileB.id].sort().join(":");
}

function ProfileCard({ profile }: { profile: DuplicateProfile }) {
  const isSignedIn = profile.supabaseUserId !== null;
  const yearsDisplay = profile.campYears.length > 0 ? profile.campYears.join(", ") : "—";

  return (
    <div className="rounded-md border bg-base-200/50 p-3 text-sm">
      <div className="mb-2 font-medium">
        {profile.firstName} {profile.lastName}
      </div>
      <dl className="space-y-1 text-base-content/70">
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-base-content/50">Email</dt>
          <dd className="truncate">{profile.email ?? "No email on file"}</dd>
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
              <span className="badge badge-success badge-sm">Has auth account</span>
            ) : (
              <span className="badge badge-ghost badge-sm">No auth account</span>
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
