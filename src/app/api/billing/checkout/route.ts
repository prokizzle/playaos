import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getAppUrl } from "@/lib/app-url";
import { getPlatformUser } from "@/lib/auth/platform";
import { getOrCreateStripeCustomer } from "@/lib/billing/get-or-create-stripe-customer";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { getStripe } from "@/lib/stripe";

function getPriceId(planId: string, interval: string): string | undefined {
  const map: Record<string, Record<string, string | undefined>> = {
    camp: {
      monthly: process.env.STRIPE_PRICE_CAMP_MONTHLY,
      annual: process.env.STRIPE_PRICE_CAMP_ANNUAL,
    },
    network: {
      monthly: process.env.STRIPE_PRICE_NETWORK_MONTHLY,
      annual: process.env.STRIPE_PRICE_NETWORK_ANNUAL,
    },
  };
  return map[planId]?.[interval];
}

const checkoutSchema = z.object({
  planId: z.enum(["camp", "network"]),
  interval: z.enum(["monthly", "annual"]),
  orgId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const user = await getPlatformUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = checkoutSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { planId, interval, orgId } = parsed.data;

  const priceId = getPriceId(planId, interval);
  if (!priceId) {
    return NextResponse.json({ error: "Billing not configured for this plan" }, { status: 503 });
  }

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { ownerSupabaseUserId: true },
  });

  if (!org || org.ownerSupabaseUserId !== user.id) {
    return NextResponse.json({ error: "Organization not found" }, { status: 404 });
  }

  const appUrl = getAppUrl();
  if (!appUrl) {
    return NextResponse.json({ error: "Billing not configured for this environment" }, { status: 503 });
  }

  try {
    const customerId = await getOrCreateStripeCustomer(orgId);
    const stripe = getStripe();

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${appUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/billing/cancel`,
      metadata: { orgId },
    });

    if (!session.url) {
      return NextResponse.json({ error: "Stripe did not provide a checkout URL" }, { status: 502 });
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    logError(error, { action: "billing/checkout", extra: { orgId, planId, interval } });
    return NextResponse.json({ error: "Failed to create checkout session" }, { status: 500 });
  }
}
