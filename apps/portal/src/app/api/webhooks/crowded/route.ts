import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import {
  CONTACT_NOT_FOUND_ERROR,
  type CrowdedUnattributedReason,
  INTENT_ALREADY_PAID_ERROR,
  INVALID_PAYLOAD_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR,
  processCrowdedPayment,
} from "@playa-os/portal-data/crowded/processors/process-payment";
import type {
  CrowdedPaymentEventData,
  CrowdedWebhookBatch,
  CrowdedWebhookEventEnvelope,
} from "@playa-os/portal-data/crowded/types";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyCrowdedSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import { eq } from "drizzle-orm";

/**
 * Non-retryable processor outcomes — acked (200) rather than retried. The route already
 * guards against a malformed timestamp before calling the processor, but the processor is
 * exported for reuse and validates independently — a future caller without the same guard
 * must not retry-loop on INVALID_PAYLOAD_ERROR either.
 */
const ACKED_PROCESSOR_ERRORS: ReadonlySet<string> = new Set([
  CONTACT_NOT_FOUND_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR,
  INVALID_PAYLOAD_ERROR,
  // A second Crowded payment on an intent another payment already completed (playa-0i3qp.11.68):
  // retrying cannot change it; the crowded_intent_already_paid warn line is the alert.
  INTENT_ALREADY_PAID_ERROR,
]);

function isPaymentSucceededEvent(
  event: CrowdedWebhookEventEnvelope,
): event is CrowdedWebhookEventEnvelope<CrowdedPaymentEventData> {
  if (event.eventType !== "collect.payment.succeeded") return false;
  if (typeof event.context?.chapterId !== "string") return false;
  // A malformed timestamp propagates to Date.UTC-derived writes in the processor
  // (member_add_ons.year is NOT NULL integer) — reject here so it acks once instead
  // of insert-failing into an endless retry loop.
  if (!event.timestamp || Number.isNaN(Date.parse(event.timestamp))) return false;
  const data = event.data as Record<string, unknown> | undefined;
  // Validate every field the processor reads — an unsound predicate would let a malformed but
  // signed payload through and 500-loop on the missing fields.
  return (
    !!data &&
    typeof data.paymentId === "string" &&
    typeof data.intentId === "string" &&
    typeof data.collectionId === "string" &&
    typeof data.contactId === "string" &&
    typeof data.amount === "number" &&
    Number.isFinite(data.amount) &&
    data.amount > 0 &&
    typeof data.method === "string"
  );
}

function isWebhookBatch(value: unknown): value is CrowdedWebhookBatch {
  if (typeof value !== "object" || value === null) return false;
  const batch = value as Record<string, unknown>;
  return Array.isArray(batch.events);
}

/**
 * Crowded inbound webhook receiver (PLA-679, Slice 5). Unlike Givebutter's per-org
 * webhook secret, Crowded registers one webhook per partner account (PlayaOS as a
 * whole) — org resolution happens per-event, from event.context.chapterId against
 * organizations.crowded_chapter_id, not from the request host.
 */
export async function POST(request: NextRequest) {
  const rawSignature = request.headers.get("x-webhook-signature") ?? "";
  // Header value is "sha256=<hex>"; verifyCrowdedSignature compares the raw hex digest.
  const signature = rawSignature.startsWith("sha256=") ? rawSignature.slice("sha256=".length) : rawSignature;
  const rawPayload = await request.text();

  const secret = process.env.CROWDED_WEBHOOK_SECRET;
  if (!secret) {
    logWarning("Crowded webhook rejected: CROWDED_WEBHOOK_SECRET not configured", {
      action: "webhook:crowded",
      extra: { reason: "no_secret" },
    });
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  if (!verifyCrowdedSignature(rawPayload, signature, secret)) {
    logWarning("Crowded webhook signature verification failed", {
      action: "webhook:crowded",
      extra: { reason: "bad_signature" },
    });
    return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401 });
  }

  let batch: unknown;
  try {
    batch = JSON.parse(rawPayload);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }

  if (!isWebhookBatch(batch)) {
    return new Response(JSON.stringify({ error: "Invalid batch payload" }), { status: 400 });
  }

  // The docs' own idempotency guidance ("store processed eventId, skip duplicates") is satisfied
  // transitively here: processCrowdedPayment upserts on payments.crowded_payment_id (unique), so
  // a redelivered batch naturally no-ops rather than double-crediting.
  let retryable = false;
  // Recorded payments that credited nothing (playa-0i3qp.11.4.6): acked, never retried, and
  // listed in the 200 body so the outcome is visible to the sender and in request logs.
  const unattributed: { eventId: string; reason: CrowdedUnattributedReason }[] = [];
  // Cache org lookups across the batch — events from the same chapter are common (batching
  // groups related events), so this avoids one findFirst per event for the typical batch.
  const orgByChapterId = new Map<string, { id: string } | null>();

  for (const event of batch.events) {
    // A batch element can be anything — guard before touching any property.
    if (typeof event !== "object" || event === null) {
      logWarning("Crowded webhook batch contained a non-object event", { action: "webhook:crowded" });
      continue;
    }

    const candidateEvent = event as CrowdedWebhookEventEnvelope;
    if (!isPaymentSucceededEvent(candidateEvent)) {
      logWarning("Crowded webhook event unhandled or malformed", {
        action: "webhook:crowded",
        extra: { eventId: candidateEvent.eventId, eventType: candidateEvent.eventType },
      });
      continue;
    }

    try {
      const chapterId = candidateEvent.context.chapterId;
      let org = orgByChapterId.get(chapterId);
      if (org === undefined) {
        org =
          (await dbAdmin.query.organizations.findFirst({
            where: eq(organizations.crowdedChapterId, chapterId),
            columns: { id: true },
          })) ?? null;
        orgByChapterId.set(chapterId, org);
      }

      if (!org) {
        logWarning("Crowded webhook event for an unresolvable chapter", {
          action: "webhook:crowded",
          extra: { eventId: candidateEvent.eventId, chapterId },
        });
        continue;
      }

      const result = await processCrowdedPayment({ db: dbAdmin }, candidateEvent, org.id);
      if (result.success && result.unattributed) {
        unattributed.push({ eventId: candidateEvent.eventId, reason: result.unattributed });
      }
      if (!result.success) {
        logWarning("Crowded collect.payment.succeeded processing did not complete", {
          action: "webhook:crowded",
          extra: { eventId: candidateEvent.eventId, orgId: org.id, error: result.error },
        });
        if (!result.error || !ACKED_PROCESSOR_ERRORS.has(result.error)) {
          retryable = true;
        }
      }
    } catch (err) {
      // An org-lookup failure or any other unexpected throw must not crash the whole batch
      // silently — log it (Sentry) and retry, same as a retryable processor failure.
      logError(err, { action: "webhook:crowded", extra: { eventId: candidateEvent.eventId } });
      retryable = true;
    }
  }

  // A transient failure on any event retries the WHOLE batch — safe, since every event's
  // handling is idempotent (payments.crowded_payment_id, member_add_ons (memberId, addOnId, year)).
  if (retryable) {
    return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
  }

  const body = unattributed.length
    ? { received: true, batchId: batch.batchId, unattributed }
    : { received: true, batchId: batch.batchId };
  return new Response(JSON.stringify(body), { status: 200 });
}
