import "server-only";

import { db, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

export interface OrgBilling {
  plan: string | null;
  planExpiresAt: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

/** Billing-relevant columns for an org. Authz is enforced by the caller. */
export async function getOrgBilling(orgId: string): Promise<OrgBilling | null> {
  const [org] = await db
    .select({
      plan: organizations.plan,
      planExpiresAt: organizations.planExpiresAt,
      stripeCustomerId: organizations.stripeCustomerId,
      stripeSubscriptionId: organizations.stripeSubscriptionId,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org ?? null;
}
