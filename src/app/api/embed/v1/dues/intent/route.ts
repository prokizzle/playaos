import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedRequest } from "@playa-os/portal-infra/embed/auth";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { feeTiers } from "@/lib/drizzle/schema/schema";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

const RV_TIER_NAMES = ["rv_30amp", "rv_50amp"] as const;

const bodySchema = z.object({
  tierId: z
    .string()
    .min(1)
    .refine((id) => !RV_TIER_NAMES.includes(id as (typeof RV_TIER_NAMES)[number]), {
      message: "RV add-on tiers cannot be paid via the embed widget",
    }),
});

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * POST /api/embed/v1/dues/intent
 *
 * Authenticated — requires X-Camp-Key + Authorization: Bearer <clerk-jwt>.
 * Creates a Stripe PaymentIntent for the requested dues tier.
 * Returns { clientSecret, amount, currency } so the SDK can mount Stripe Elements.
 *
 * PCI SAQ-A: card data never touches PlayaOS servers — only the PaymentIntent
 * client_secret is returned. Stripe.js in the browser completes the charge.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateEmbedRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  const { orgId, profileId } = auth;

  let body: z.infer<typeof bodySchema>;
  try {
    const raw = await request.json();
    const result = bodySchema.safeParse(raw);
    if (!result.success) return apiError("Invalid request body", 400, embedApiHeaders());
    body = result.data;
  } catch {
    return apiError("Invalid JSON", 400, embedApiHeaders());
  }

  const year = new Date().getFullYear();

  try {
    const tier = await db.query.feeTiers.findFirst({
      columns: { name: true, displayName: true, amount: true },
      where: and(
        eq(feeTiers.orgId, orgId),
        eq(feeTiers.name, body.tierId),
        eq(feeTiers.year, year),
        eq(feeTiers.isActive, true),
      ),
      orderBy: [asc(feeTiers.amount)],
    });

    if (!tier) {
      return apiError("Tier not found or not active", 404, embedApiHeaders());
    }

    const amountCents = Math.round(Number(tier.amount) * 100);
    if (amountCents <= 0) {
      return apiError("Tier amount must be greater than zero", 422, embedApiHeaders());
    }

    const stripe = getStripe();
    const intent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency: "usd",
      metadata: {
        orgId,
        profileId,
        tierId: body.tierId,
        year: String(year),
        source: "embed_dues",
      },
      automatic_payment_methods: { enabled: true },
    });

    if (!intent.client_secret) {
      return apiError("Stripe did not return a client secret", 500, embedApiHeaders());
    }

    return apiSuccess(
      {
        clientSecret: intent.client_secret,
        amount: amountCents,
        currency: "usd",
        tierId: body.tierId,
        tierName: tier.displayName ?? tier.name,
      },
      200,
      embedApiHeaders(),
    );
  } catch (err) {
    logError(err, { action: "embed/v1/dues/intent" });
    return apiError("Internal server error", 500, embedApiHeaders());
  }
}
