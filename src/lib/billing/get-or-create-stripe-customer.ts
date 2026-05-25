import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";
import { getStripe } from "@/lib/stripe";

export async function getOrCreateStripeCustomer(orgId: string): Promise<string> {
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { stripeCustomerId: true, name: true, ownerSupabaseUserId: true },
  });

  if (!org) {
    throw new Error(`Organization ${orgId} not found`);
  }

  if (org.stripeCustomerId) {
    return org.stripeCustomerId;
  }

  const ownerProfile = org.ownerSupabaseUserId
    ? await db.query.profiles.findFirst({
        where: and(eq(profiles.supabaseUserId, org.ownerSupabaseUserId), eq(profiles.orgId, orgId)),
        columns: { email: true },
      })
    : undefined;

  const stripe = getStripe();
  const customer = await stripe.customers.create(
    {
      name: org.name ?? undefined,
      email: ownerProfile?.email,
      metadata: { orgId },
    },
    { idempotencyKey: `org:${orgId}:customer:create` },
  );

  // Conditional update guards against concurrent callers — only one write succeeds
  const rows = await db
    .update(organizations)
    .set({ stripeCustomerId: customer.id })
    .where(and(eq(organizations.id, orgId), isNull(organizations.stripeCustomerId)))
    .returning({ stripeCustomerId: organizations.stripeCustomerId });

  if (rows.length === 0) {
    // A concurrent call won the race; read back what it wrote
    const updated = await db.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { stripeCustomerId: true },
    });
    if (!updated?.stripeCustomerId) {
      throw new Error(`Failed to resolve Stripe customer for organization ${orgId} after concurrent create`);
    }
    return updated.stripeCustomerId;
  }

  return customer.id;
}
