/**
 * Payment attribution markers (playa-0i3qp.11.69): money that arrived and was recorded, but credited
 * nothing, so an admin has to look at it.
 *
 *   event-attribution:<paymentId>    Givebutter campaign mapped to no single event or year
 *   ticket-activation:<paymentId>    Givebutter ticket for an attendee with no event participation
 *   crowded-attribution:<paymentId>  Crowded collection no add-on or dues collection claims
 *
 * The processors write them with `flagPaymentMarker` and close them with `resolvePaymentMarker` when
 * a later delivery attributes the payment. An admin dismisses one at /admin/payments/unattributed.
 * Other markers in the same table (refund:, campaign:, unmatched: from givebutter/reconciliation.ts)
 * are internal once-only alerts and never reach the queue.
 */

import type { Tx } from "@playa-os/db";
import { transactionReconciliationSkipped as markers } from "@playa-os/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export const PAYMENT_MARKER_PREFIXES = ["event-attribution", "ticket-activation", "crowded-attribution"] as const;
export type PaymentMarkerPrefix = (typeof PAYMENT_MARKER_PREFIXES)[number];

export function paymentMarkerKey(prefix: PaymentMarkerPrefix, paymentId: string) {
  return `${prefix}:${paymentId}`;
}

type MarkerTx = Pick<Tx, "insert" | "update">;

interface FlagInput {
  orgId: string;
  markerKey: string;
  reason: string;
}

/**
 * Record (or re-record) a marker. Idempotent per key: a redelivery bumps last_seen_at and takes the
 * latest reason. A marker the processor resolved reopens, because the payment is unattributed again.
 * A dismissed marker stays dismissed while the reason is the one the admin dismissed; a different
 * reason is a new problem, so it reopens.
 */
export async function flagPaymentMarker(tx: MarkerTx, input: FlagInput): Promise<void> {
  const staysClosed = sql`${markers.resolution} = 'dismissed' AND ${markers.resolvedReason} = excluded.reason`;
  const keepIfClosed = (column: AnyPgColumn) => sql`CASE WHEN ${staysClosed} THEN ${column} ELSE NULL END`;
  await tx
    .insert(markers)
    .values({ orgId: input.orgId, markerKey: input.markerKey, reason: input.reason })
    .onConflictDoUpdate({
      target: [markers.orgId, markers.markerKey],
      set: {
        lastSeenAt: sql`now()`,
        reason: sql`excluded.reason`,
        resolvedAt: keepIfClosed(markers.resolvedAt),
        resolution: keepIfClosed(markers.resolution),
        resolvedReason: keepIfClosed(markers.resolvedReason),
        resolvedByProfileId: keepIfClosed(markers.resolvedByProfileId),
        resolutionNote: keepIfClosed(markers.resolutionNote),
      },
    });
}

/** Close an open marker once the payment is attributed. A dismissed or missing marker is left alone. */
export async function resolvePaymentMarker(tx: MarkerTx, orgId: string, markerKey: string): Promise<void> {
  await tx
    .update(markers)
    .set({ resolvedAt: sql`now()`, resolution: "auto_resolved" })
    .where(and(eq(markers.orgId, orgId), eq(markers.markerKey, markerKey), isNull(markers.resolvedAt)));
}
