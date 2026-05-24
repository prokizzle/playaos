import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import type Stripe from "stripe";

import { getStripe } from "@/lib/stripe";
import { processStripeEvent } from "@/lib/webhooks/stripe";

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    logError("STRIPE_WEBHOOK_SECRET not configured", { action: "webhook:stripe" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  // Stripe requires the raw body — JSON.parse loses the bytes the signature was computed over.
  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(rawBody, signature, secret);
  } catch (err) {
    logWarning("Stripe webhook signature verification failed", {
      action: "webhook:stripe",
      extra: { error: err instanceof Error ? err.message : String(err) },
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    await processStripeEvent(event);
    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, {
      action: "webhook:stripe",
      extra: { eventType: event.type, eventId: event.id },
    });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
