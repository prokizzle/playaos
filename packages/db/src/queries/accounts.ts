import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { dbAdmin } from "../client";
import { profiles } from "../schema/schema";

export interface AccountRow {
  id: string;
  email: string | null;
  name: string | null;
  firstName: string;
  lastName: string;
  role: string | null;
  adminRoles: string[] | null;
  isDeveloper: boolean | null;
  status: string | null;
  invitedAt: string | null;
  createdAt: string | null;
}

const ACCOUNT_COLUMNS = {
  id: true,
  email: true,
  name: true,
  firstName: true,
  lastName: true,
  role: true,
  adminRoles: true,
  isDeveloper: true,
  status: true,
  invitedAt: true,
  createdAt: true,
} as const;

/**
 * List accounts (profiles) for an org with their role + admin sub-roles, for
 * the consolidated account-management view. Paginated via limit/offset.
 */
export async function listAccounts(
  orgId: string,
  { limit, offset }: { limit: number; offset: number },
): Promise<AccountRow[]> {
  return dbAdmin.query.profiles.findMany({
    where: eq(profiles.orgId, orgId),
    columns: ACCOUNT_COLUMNS,
    orderBy: [asc(profiles.createdAt), asc(profiles.id)],
    limit,
    offset,
  });
}

export type BulkInviteStatus = "invited" | "already_member" | "not_invitable" | "error";

export interface BulkInviteResult {
  /** Echoes the caller's input address, so always present — unlike a profile row. */
  email: string;
  status: BulkInviteStatus;
  error?: string;
}

/**
 * Statuses eligible for a member invite. Mirrors `INVITABLE_STATUSES` in
 * apps/portal/src/app/admin/members/import-actions.ts.
 */
const INVITABLE_STATUSES = ["active", "approved", "registered"];

/**
 * Bulk member invite by email. Mirrors the portal invite primitive
 * (`sendInviteToMember` in apps/portal/src/app/admin/members/import-actions.ts):
 * the actual welcome/invite email is sent by a third-party service, so the DB
 * layer only marks an existing org profile as invited (`invitedAt`).
 *
 * Per-email outcomes:
 *  - profile found, invitable status, not yet invited → marked invited → "invited"
 *  - profile found, invitable status, but a concurrent request invited it first
 *    (UPDATE no-op) → "already_member"
 *  - profile found, already invited → "already_member"
 *  - profile found, status not invitable → "not_invitable"
 *  - no profile in the org for that email → "error"
 *
 * Org-scoped: only profiles belonging to `orgId` are ever matched or mutated.
 */
export async function bulkInviteByEmail(orgId: string, emails: string[]): Promise<BulkInviteResult[]> {
  const normalized = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()))).filter(Boolean);
  if (normalized.length === 0) return [];

  // citext email comparison is case-insensitive in Postgres; match on the
  // org-scoped set so cross-tenant emails are never touched.
  const existing = await dbAdmin.query.profiles.findMany({
    where: and(eq(profiles.orgId, orgId), inArray(profiles.email, normalized)),
    columns: { id: true, email: true, status: true, invitedAt: true },
  });

  // A row matched by `inArray(profiles.email, …)` necessarily has an address — a NULL
  // can never match — but `email` is nullable since ADR-060, so narrow explicitly
  // rather than asserting. Address-less members simply aren't invitable by email.
  const byEmail = new Map(existing.flatMap((p) => (p.email ? ([[p.email.toLowerCase(), p]] as const) : [])));

  // Candidates: existing, invitable status, not already invited in the snapshot.
  const toInvite = existing
    .filter((p) => !p.invitedAt && p.status !== null && INVITABLE_STATUSES.includes(p.status))
    .map((p) => p.id);

  // RETURNING the actually-updated ids guards against the race where a concurrent
  // request stamped invitedAt between the findMany and this UPDATE: the
  // isNull(invitedAt) predicate no-ops that row, so it's absent from invitedIds
  // and we report "already_member" rather than a stale "invited".
  let invitedIds = new Set<string>();
  if (toInvite.length > 0) {
    const updated = await dbAdmin
      .update(profiles)
      .set({ invitedAt: new Date().toISOString() })
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, toInvite), isNull(profiles.invitedAt)))
      .returning({ id: profiles.id });
    invitedIds = new Set(updated.map((r) => r.id));
  }

  return normalized.map((email) => {
    const profile = byEmail.get(email);
    if (!profile) return { email, status: "error" as const, error: "No member found for this email in the camp" };
    if (invitedIds.has(profile.id)) return { email, status: "invited" as const };
    if (profile.invitedAt) return { email, status: "already_member" as const };
    if (profile.status === null || !INVITABLE_STATUSES.includes(profile.status)) {
      return { email, status: "not_invitable" as const };
    }
    // Existed, invitable, not invited in snapshot, yet not in invitedIds →
    // a concurrent request invited it first.
    return { email, status: "already_member" as const };
  });
}
