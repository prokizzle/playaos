import type { NextRequest } from "next/server";

import { getOrgIdByStripeCustomerId } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { organizations, webhookLogs } from "@playa-os/db/schema";
import { getStripe } from "@playa-os/portal-infra/billing/stripe";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import type Stripe from "stripe";

/**
 * Stripe subscription webhook (M5 / PLA-875), served at /api/webhooks/stripe.
 *
 * Mirrors the Givebutter route (ADR-031/046): read the RAW body before any
 * parse, verify the signature (here via stripe.webhooks.constructEvent with the
 * single global STRIPE_WEBHOOK_SECRET), then apply the plan change with dbAdmin
 * (service-role — webhooks are unauthenticated system callers). Idempotency is
 * enforced by the webhook_logs partial-unique (provider, provider_event_id)
 * index: we claim the event id before processing, so a Stripe retry after a
 * successful run is a no-op.
 *
 * Handled: checkout.session.completed (upgrade → paid tier) and
 * customer.subscription.deleted (downgrade → free). Everything else is ACKed.
 */

interface PlanUpdate {
  orgId: string;
  set: Partial<{ plan: string; stripeCustomerId: string | null; stripeSubscriptionId: string | null }>;
}

/** A checkout session must carry one of the paid tiers in its metadata. */
function isPaidPlan(value: string | undefined): value is "camp" | "network" {
  return value === "camp" || value === "network";
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * A Stripe reference field (customer/subscription) is a string id in a raw
 * webhook event, but can be an expanded `{ id }` object if the endpoint expands
 * it. Extract the id either way so an expanded event isn't misread as unmapped.
 */
function idFromRef(ref: unknown): string | null {
  if (typeof ref === "string") return ref;
  if (ref && typeof ref === "object" && typeof (ref as { id?: unknown }).id === "string") {
    return (ref as { id: string }).id;
  }
  return null;
}

/** Map a handled Stripe event to the org + column changes it implies, or null if unmappable. */
async function planUpdateForEvent(event: Stripe.Event): Promise<PlanUpdate | null> {
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const metaOrgId = typeof session.metadata?.orgId === "string" ? session.metadata.orgId : null;
    const customerId = idFromRef(session.customer);
    const orgId = metaOrgId ?? (customerId ? await getOrgIdByStripeCustomerId(customerId) : null);
    if (!orgId) return null;

    const plan = session.metadata?.plan;
    if (!isPaidPlan(plan)) {
      // A completed checkout with no/invalid paid tier must NOT silently downgrade a payer.
      logWarning("Stripe checkout.session.completed without a valid paid plan in metadata", {
        action: "webhook:stripe",
        extra: { orgId, plan: plan ?? null },
      });
      return null;
    }

    // Only include the id columns when the event actually carries them — a checkout
    // completed without a customer/subscription (and orgId came from metadata) must
    // NOT null out an existing stripeCustomerId (it's how a later cancellation
    // resolves the org) or stripeSubscriptionId.
    const set: PlanUpdate["set"] = { plan };
    if (customerId) set.stripeCustomerId = customerId;
    const subscriptionId = idFromRef(session.subscription);
    if (subscriptionId) set.stripeSubscriptionId = subscriptionId;
    return { orgId, set };
  }

  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId = idFromRef(subscription.customer);
    const orgId = customerId ? await getOrgIdByStripeCustomerId(customerId) : null;
    if (!orgId) return null;
    return { orgId, set: { plan: "free", stripeSubscriptionId: null } };
  }

  return null;
}

export async function POST(request: NextRequest): Promise<Response> {
  const signature = request.headers.get("stripe-signature") ?? "";
  const rawPayload = await request.text();

  // Both secrets are required. Check them up front so a missing STRIPE_SECRET_KEY
  // returns a retryable 500 rather than getStripe() throwing inside the verify
  // try/catch below and masking the misconfig as a non-retryable 400.
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) {
    logError(new Error("Stripe webhook is missing STRIPE_WEBHOOK_SECRET or STRIPE_SECRET_KEY"), {
      action: "webhook:stripe",
    });
    return Response.json({ error: "Webhook not configured" }, { status: 500 });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(rawPayload, signature, secret);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  const update = await planUpdateForEvent(event);
  if (!update) {
    // Unhandled type, or a handled type we couldn't map to an org — ACK so Stripe stops retrying.
    return Response.json({ received: true, applied: false }, { status: 200 });
  }

  // Idempotency claim on the partial-unique (provider, provider_event_id) index.
  // On conflict, only a row that already reached 'processed' is a true duplicate;
  // a 'pending'/'failed' row is a prior attempt Stripe is retrying, so we re-process.
  try {
    await dbAdmin.insert(webhookLogs).values({
      provider: "stripe",
      eventType: event.type,
      payload: event as unknown as Record<string, unknown>,
      orgId: update.orgId,
      providerEventId: event.id,
      processingStatus: "pending",
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const existing = await dbAdmin.query.webhookLogs.findFirst({
      where: and(eq(webhookLogs.provider, "stripe"), eq(webhookLogs.providerEventId, event.id)),
      columns: { processingStatus: true },
    });
    if (existing?.processingStatus === "processed") {
      return Response.json({ received: true, duplicate: true }, { status: 200 });
    }
    // Fall through to re-process a pending/failed prior attempt (transient-failure retry).
  }

  // Event-ordering guard (PLA-888): Stripe gives no delivery-order guarantee and retries
  // for days, so a redelivered OLDER event could re-apply a stale plan over a newer state
  // (e.g. a superseded checkout redelivered after a cancellation). Skip when a strictly
  // newer event has already been applied to this org. Same-event redelivery is handled
  // above by the (provider, event id) idempotency; this guards DIFFERENT, out-of-order events.
  //
  // Atomic compare-and-set: apply the plan change (and stamp lastStripeEventAt) ONLY when
  // this event is newer than the last one applied. A single conditional UPDATE is
  // concurrency-safe — unlike a read-then-update, two events processed in parallel can't
  // both pass a stale check and let the older one clobber the newer.
  const eventAtIso = new Date(event.created * 1000).toISOString();
  try {
    const applied = await dbAdmin
      .update(organizations)
      .set({ ...update.set, lastStripeEventAt: eventAtIso })
      .where(
        and(
          eq(organizations.id, update.orgId),
          or(isNull(organizations.lastStripeEventAt), lt(organizations.lastStripeEventAt, eventAtIso)),
        ),
      )
      .returning({ id: organizations.id });

    await dbAdmin
      .update(webhookLogs)
      .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
      .where(and(eq(webhookLogs.provider, "stripe"), eq(webhookLogs.providerEventId, event.id)));

    // 0 rows updated → a strictly-newer event already applied; this one is superseded.
    if (applied.length === 0) {
      return Response.json({ received: true, superseded: true }, { status: 200 });
    }
  } catch (err) {
    logError(err, { action: "webhook:stripe", extra: { orgId: update.orgId, eventType: event.type } });
    await dbAdmin
      .update(webhookLogs)
      .set({ processingStatus: "failed", errorMessage: err instanceof Error ? err.message : "unknown" })
      .where(and(eq(webhookLogs.provider, "stripe"), eq(webhookLogs.providerEventId, event.id)))
      .catch(() => undefined);
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }

  return Response.json({ received: true, applied: true }, { status: 200 });
}
