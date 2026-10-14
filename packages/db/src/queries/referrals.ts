import { and, desc, eq, inArray } from "drizzle-orm";

import { dbAdmin } from "../client";
import { profiles, referrals } from "../schema/schema";

/** Roles that may confer a referral boost. Status is intentionally not gated (PLA-1102). */
export const ELIGIBLE_REFERRER_ROLES = ["member", "admin", "super_admin"] as const;

export function isEligibleReferrerRole(role: string | null | undefined): boolean {
  return role != null && (ELIGIBLE_REFERRER_ROLES as readonly string[]).includes(role);
}

type ReferralInput = {
  referrerId: string;
  referredEmail: string;
  referredName?: string | null;
};

/** List referrals for an org, newest first; optionally only one member's (PLA-1195). */
export async function listReferrals(orgId: string, filters: { referrerId?: string } = {}) {
  const conditions = [eq(referrals.orgId, orgId)];
  if (filters.referrerId !== undefined) conditions.push(eq(referrals.referrerId, filters.referrerId));
  return dbAdmin.query.referrals.findMany({
    where: and(...conditions),
    orderBy: desc(referrals.createdAt),
  });
}

/** Get a single referral by ID, scoped to the org. */
export async function getReferralById(id: string, orgId: string) {
  return dbAdmin.query.referrals.findFirst({
    where: and(eq(referrals.id, id), eq(referrals.orgId, orgId)),
  });
}

/** Org-scoped code lookup that ignores applicant codes. */
export async function findEligibleReferrerByCode(
  orgId: string,
  code: string,
  client: Pick<typeof dbAdmin, "query"> = dbAdmin,
) {
  if (!code) return null;
  return client.query.profiles.findFirst({
    columns: { id: true, role: true },
    where: and(
      eq(profiles.orgId, orgId),
      eq(profiles.referralCode, code),
      inArray(profiles.role, [...ELIGIBLE_REFERRER_ROLES]),
    ),
  });
}

/**
 * Create a referral in an org. Returns the inserted row, or null when the
 * referrer is missing, cross-tenant, or not an eligible role (PLA-1102).
 */
export async function createReferral(orgId: string, input: ReferralInput) {
  return dbAdmin.transaction(async (tx) => {
    const referrer = await tx.query.profiles.findFirst({
      columns: { id: true, role: true },
      where: and(eq(profiles.id, input.referrerId), eq(profiles.orgId, orgId)),
    });
    if (!referrer || !isEligibleReferrerRole(referrer.role)) return null;

    const [row] = await tx
      .insert(referrals)
      .values({
        referrerId: input.referrerId,
        referredEmail: input.referredEmail,
        referredName: input.referredName ?? null,
        orgId,
      })
      .returning();
    return row;
  });
}
