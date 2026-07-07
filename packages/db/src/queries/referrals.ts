import { and, desc, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { profiles, referrals } from "../schema/schema";

type ReferralInput = {
  referrerId: string;
  referredEmail: string;
  referredName?: string | null;
};

/** List all referrals for an org, newest first. */
export async function listReferrals(orgId: string) {
  return dbAdmin.query.referrals.findMany({
    where: eq(referrals.orgId, orgId),
    orderBy: desc(referrals.createdAt),
  });
}

/** Get a single referral by ID, scoped to the org. */
export async function getReferralById(id: string, orgId: string) {
  return dbAdmin.query.referrals.findFirst({
    where: and(eq(referrals.id, id), eq(referrals.orgId, orgId)),
  });
}

/**
 * Create a referral in an org. Returns the inserted row, or null when the
 * referrer is not a profile in this org (guards against cross-tenant
 * referrer_id references — the API key's org must own the referrer).
 */
export async function createReferral(orgId: string, input: ReferralInput) {
  return dbAdmin.transaction(async (tx) => {
    const referrer = await tx.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, input.referrerId), eq(profiles.orgId, orgId)),
    });
    if (!referrer) return null;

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
