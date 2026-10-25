import { eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { organizations } from "../schema/schema";

/**
 * Get organization config. Used by the MCP `playaos_get_org` tool to expose
 * camp settings (terminology, features, branding) so AI agents understand
 * the org's customization without needing to call multiple endpoints.
 */
export async function getOrgConfig(orgId: string) {
  return dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: {
      id: true,
      name: true,
      slug: true,
      preset: true,
      customDomain: true,
      settings: true,
      features: true,
      plan: true,
      logoUrl: true,
      tagline: true,
      description: true,
    },
  });
}

/**
 * Resolve the org that owns a Stripe customer, or null. Used by the Stripe
 * webhook (M5) for subscription events whose payload carries only the customer
 * id (e.g. customer.subscription.deleted), where checkout metadata isn't present.
 */
export async function getOrgIdByStripeCustomerId(customerId: string): Promise<string | null> {
  // dbAdmin (RLS-bypass) — the Stripe webhook is an unauthenticated system caller.
  const row = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.stripeCustomerId, customerId),
    columns: { id: true },
  });
  return row?.id ?? null;
}
