import { dbAdmin } from "@playa-os/db/client";
import { outboundWebhookDeliveries, outboundWebhookEndpoints } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { OutboundWebhookQueuePayload } from "@playa-os/portal-infra/queue/types";
import { and, eq } from "drizzle-orm";

import { createHash } from "node:crypto";

/**
 * Outbound webhook emitter (ADR-025, PLA-651 Slice 2).
 *
 * Writes a `pending` delivery row per matching endpoint and enqueues a job on
 * the `outbound_webhook` pgmq queue. The Edge Function delivery worker does the
 * actual signed HTTP POST out-of-band; this runs on the system (RLS-bypassing)
 * path via `dbAdmin`, so all queries are explicitly scoped to `orgId`.
 *
 * At-least-once: deliveries are upserted with `onConflictDoNothing` keyed on the
 * `(endpoint_id, event_id)` UNIQUE constraint, so a re-fired emit for the same
 * stable `eventId` does not create duplicate delivery rows.
 */

/** The body that is HMAC-signed and POSTed to the endpoint, serialized verbatim. */
interface WebhookEventBody {
  event: string;
  eventId: string;
  orgId: string;
  createdAt: string;
  data: Record<string, unknown>;
}

export async function emitWebhookEvent(args: {
  orgId: string;
  eventType: string;
  eventId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const { orgId, eventType, eventId, payload } = args;

  // Active endpoints for the org. Filter by event subscription in JS:
  // eventFilters empty = "all events", otherwise must include eventType.
  const endpoints = await dbAdmin
    .select({
      id: outboundWebhookEndpoints.id,
      eventFilters: outboundWebhookEndpoints.eventFilters,
    })
    .from(outboundWebhookEndpoints)
    .where(and(eq(outboundWebhookEndpoints.orgId, orgId), eq(outboundWebhookEndpoints.isActive, true)));

  const matching = endpoints.filter((e) => e.eventFilters.length === 0 || e.eventFilters.includes(eventType));
  if (matching.length === 0) return;

  const body = JSON.stringify({
    event: eventType,
    eventId,
    orgId,
    createdAt: new Date().toISOString(),
    data: payload,
  } satisfies WebhookEventBody);

  const payloadHash = createHash("sha256").update(body).digest("hex");

  for (const endpoint of matching) {
    // Idempotent: skip if a delivery already exists for this (endpoint, event).
    const inserted = await dbAdmin
      .insert(outboundWebhookDeliveries)
      .values({
        orgId,
        endpointId: endpoint.id,
        eventId,
        eventType,
        status: "pending",
        attempts: 0,
        payloadHash,
      })
      .onConflictDoNothing({
        target: [outboundWebhookDeliveries.endpointId, outboundWebhookDeliveries.eventId],
      })
      .returning({ id: outboundWebhookDeliveries.id });

    const deliveryId = inserted[0]?.id;
    // No row inserted => a delivery already exists (re-fire); don't re-enqueue.
    if (!deliveryId) continue;

    const message: OutboundWebhookQueuePayload = {
      type: "outbound_webhook",
      deliveryId,
      endpointId: endpoint.id,
      orgId,
      eventType,
      eventId,
      body,
      retryCount: 0,
    };
    // Isolate per-endpoint enqueue failures: one endpoint's queue error must not
    // drop the remaining matching endpoints. The `pending` delivery row is
    // already inserted, so it stays available for recovery/retry.
    try {
      await enqueue("outbound_webhook", message);
    } catch (err) {
      logError(err, {
        action: "webhooks.emit.enqueue",
        extra: { orgId, endpointId: endpoint.id, deliveryId, eventId },
      });
    }
  }
}

/**
 * Emit the `application.status_changed` event (ADR-025's first concrete event).
 *
 * Idempotency key: `appl_<applicationId>_<newStatus>_<isoTimestamp>`. The
 * timestamp makes each distinct transition unique (so re-entering a status
 * after a revert emits a fresh delivery), while the UNIQUE(endpoint, eventId)
 * constraint dedupes an accidental double-fire of the *same* emit call.
 */
export async function emitApplicationStatusChanged(args: {
  orgId: string;
  applicationId: string;
  userId: string;
  status: string;
  previousStatus?: string | null;
}): Promise<void> {
  const { orgId, applicationId, userId, status, previousStatus } = args;
  const occurredAt = new Date().toISOString();
  const eventId = `appl_${applicationId}_${status}_${occurredAt}`;

  await emitWebhookEvent({
    orgId,
    eventType: "application.status_changed",
    eventId,
    payload: {
      applicationId,
      userId,
      status,
      previousStatus: previousStatus ?? null,
      occurredAt,
    },
  });
}
