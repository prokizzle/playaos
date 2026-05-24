import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";

import { planFromPriceId } from "@/lib/billing/plan-from-price";
import { db } from "@/lib/drizzle";
import { organizations, webhookLogs } from "@/lib/drizzle/schema/schema";
import { getStripe } from "@/lib/stripe";

type ProcessReason = "duplicate" | "no orgId" | "no subscription" | "ignored" | "logged";

type ProcessResult = { processed: boolean; reason?: ProcessReason };

// Thrown when an event references a priceId we don't map to a plan. Throwing
// (instead of returning 200) keeps the route in 5xx land so Stripe will retry
// the event on its standard backoff schedule. After a misconfigured env var
// is corrected, the next retry succeeds; the dedup index prevents a double
// apply if the original delivery had partially raced. A swallowed 200 here
// would mark the event delivered forever, leaving a paying customer on free.
class UnknownPriceIdError extends Error {
  constructor(priceId: string | undefined, eventId: string) {
    super(
      `Unknown Stripe priceId ${priceId ?? "(missing)"} for event ${eventId} — env var STRIPE_PRICE_* misconfigured?`,
    );
    this.name = "UnknownPriceIdError";
  }
}

// Stripe expandable fields are either an inline object with id or the bare
// id string. The overload returns string when the input is non-nullable
// (e.g. Subscription.customer) and string | null when it is (e.g.
// Checkout.Session.customer).
function idOf<T extends { id: string }>(v: string | T): string;
function idOf<T extends { id: string }>(v: string | T | null | undefined): string | null;
function idOf<T extends { id: string }>(v: string | T | null | undefined): string | null {
  if (typeof v === "string") return v;
  return v?.id ?? null;
}

async function getOrgIdByCustomer(customerId: string): Promise<string | null> {
  const row = await db.query.organizations.findFirst({
    where: eq(organizations.stripeCustomerId, customerId),
    columns: { id: true },
  });
  return row?.id ?? null;
}

// Drizzle's transaction callback type — narrowed locally to avoid pulling in
// the full pg-core typings just for the parameter shape.
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Atomic claim + apply: insert the dedup row and run the org update in a
// single transaction. If the apply step throws (transient DB / network error),
// the transaction rolls back and the dedup row never commits — so Stripe's
// retry will succeed instead of being silently absorbed by the unique-violation
// guard. The unique partial index on (provider, provider_event_id) is still
// the dedup gate, surfaced here as the 23505 unique violation.
async function claimAndApply(event: Stripe.Event, orgId: string, apply: (tx: DbTx) => Promise<void>): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      await tx.insert(webhookLogs).values({
        provider: "stripe",
        providerEventId: event.id,
        eventType: event.type,
        payload: event as unknown as Record<string, unknown>,
        orgId,
        processedAt: new Date().toISOString(),
        processingStatus: "processed",
      });
      await apply(tx);
    });
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) return false;
    throw err;
  }
}

export async function processStripeEvent(event: Stripe.Event): Promise<ProcessResult> {
  switch (event.type) {
    case "checkout.session.completed":
      return handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, event);
    case "customer.subscription.created":
    case "customer.subscription.updated":
      return handleSubscriptionUpdated(event.data.object as Stripe.Subscription, event);
    case "customer.subscription.deleted":
      return handleSubscriptionDeleted(event.data.object as Stripe.Subscription, event);
    case "invoice.payment_failed":
      return handlePaymentFailed(event.data.object as Stripe.Invoice, event);
    default:
      return { processed: false, reason: "ignored" };
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, event: Stripe.Event): Promise<ProcessResult> {
  const customerId = idOf(session.customer);
  // Checkout session metadata.orgId is set by /api/billing/checkout — trust it
  // first; fall back to customer lookup if a session was created elsewhere.
  const orgId = session.metadata?.orgId ?? (customerId ? await getOrgIdByCustomer(customerId) : null);

  if (!orgId) {
    logError("Stripe checkout.session.completed: cannot resolve orgId", {
      action: "webhook:stripe",
      extra: { eventId: event.id, customerId, metadata: session.metadata },
    });
    return { processed: false, reason: "no orgId" };
  }

  const subscriptionId = idOf(session.subscription);

  if (!subscriptionId) {
    logWarning("Stripe checkout.session.completed: no subscription on session", {
      action: "webhook:stripe",
      extra: { eventId: event.id, orgId, mode: session.mode },
    });
    return { processed: false, reason: "no subscription" };
  }

  const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
  const priceId = subscription.items.data[0]?.price.id;
  const plan = priceId ? planFromPriceId(priceId) : null;
  if (!plan) {
    logError("Stripe checkout.session.completed: price id not mapped to a plan", {
      action: "webhook:stripe",
      extra: { eventId: event.id, priceId, orgId },
    });
    throw new UnknownPriceIdError(priceId, event.id);
  }

  const claimed = await claimAndApply(event, orgId, async (tx) => {
    // Persist stripeCustomerId here as a belt-and-suspenders backstop. PLA-386's
    // getOrCreateStripeCustomer() should have stored it before this checkout, but
    // if the customer was created externally or there was a race, downstream
    // customer.subscription.* events would otherwise fail to resolve the org.
    await tx
      .update(organizations)
      .set({
        plan,
        stripeSubscriptionId: subscriptionId,
        planExpiresAt: null,
        ...(customerId ? { stripeCustomerId: customerId } : {}),
      })
      .where(eq(organizations.id, orgId));
  });
  if (!claimed) return { processed: false, reason: "duplicate" };

  logInfo("Stripe checkout.session.completed processed", {
    action: "webhook:stripe",
    extra: { eventId: event.id, orgId, plan, subscriptionId },
  });
  return { processed: true };
}

async function handleSubscriptionUpdated(
  subscription: Stripe.Subscription,
  event: Stripe.Event,
): Promise<ProcessResult> {
  const customerId = idOf(subscription.customer);
  const orgId = await getOrgIdByCustomer(customerId);
  if (!orgId) {
    logWarning("Stripe customer.subscription.* for unknown org", {
      action: "webhook:stripe",
      extra: { eventId: event.id, customerId, subscriptionId: subscription.id },
    });
    return { processed: false, reason: "no orgId" };
  }

  const priceId = subscription.items.data[0]?.price.id;
  const plan = priceId ? planFromPriceId(priceId) : null;
  if (!plan) {
    logError("Stripe customer.subscription.*: price id not mapped to a plan", {
      action: "webhook:stripe",
      extra: { eventId: event.id, priceId, orgId },
    });
    throw new UnknownPriceIdError(priceId, event.id);
  }

  const claimed = await claimAndApply(event, orgId, async (tx) => {
    await tx
      .update(organizations)
      .set({ plan, stripeSubscriptionId: subscription.id, planExpiresAt: null })
      .where(eq(organizations.id, orgId));
  });
  if (!claimed) return { processed: false, reason: "duplicate" };

  logInfo("Stripe customer.subscription.* processed", {
    action: "webhook:stripe",
    extra: { eventId: event.id, orgId, plan, subscriptionId: subscription.id },
  });
  return { processed: true };
}

async function handleSubscriptionDeleted(
  subscription: Stripe.Subscription,
  event: Stripe.Event,
): Promise<ProcessResult> {
  const customerId = idOf(subscription.customer);
  const orgId = await getOrgIdByCustomer(customerId);
  if (!orgId) {
    logWarning("Stripe subscription.deleted for unknown org", {
      action: "webhook:stripe",
      extra: { eventId: event.id, customerId, subscriptionId: subscription.id },
    });
    return { processed: false, reason: "no orgId" };
  }

  const claimed = await claimAndApply(event, orgId, async (tx) => {
    await tx
      .update(organizations)
      .set({ plan: "free", stripeSubscriptionId: null, planExpiresAt: null })
      .where(eq(organizations.id, orgId));
  });
  if (!claimed) return { processed: false, reason: "duplicate" };

  logInfo("Stripe subscription.deleted processed", {
    action: "webhook:stripe",
    extra: { eventId: event.id, orgId, subscriptionId: subscription.id },
  });
  return { processed: true };
}

async function handlePaymentFailed(invoice: Stripe.Invoice, event: Stripe.Event): Promise<ProcessResult> {
  // Stripe handles dunning + retries; we don't downgrade on the first failure.
  // If retries exhaust, Stripe emits customer.subscription.deleted, which downgrades.
  logWarning("Stripe invoice.payment_failed", {
    action: "webhook:stripe",
    extra: { eventId: event.id, invoiceId: invoice.id, customerId: invoice.customer },
  });
  return { processed: true, reason: "logged" };
}
