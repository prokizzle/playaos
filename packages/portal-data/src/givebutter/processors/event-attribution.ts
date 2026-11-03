/**
 * Durable record of a Givebutter payment whose campaign could not be attributed.
 *
 * resolveGivebutterCampaignAttribution (dues-helpers.ts) is the only classifier. When it
 * returns unresolved (unmapped campaign, several events, or a mix of event and annual tiers),
 * the payment's dues lines keep no event, tier or year, so no view credits them. This marker
 * and the alert are how an admin learns a line needs attributing. Money that arrived is always
 * recorded; rejecting the webhook would only make Givebutter retry it until it dead-letters.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { transactionReconciliationSkipped } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

export const UNRESOLVED_ATTRIBUTION_REASON = "event_attribution_unresolved";

export interface UnresolvedAttribution {
  orgId: string;
  paymentId: string;
  campaignId: string | null;
}

/**
 * Idempotent per payment: a redelivery only bumps last_seen_at. Same shape as the ticket
 * activation marker, plus a warning and a Sentry event.
 */
export async function flagUnresolvedAttribution(tx: Tx, input: UnresolvedAttribution): Promise<void> {
  await tx
    .insert(transactionReconciliationSkipped)
    .values({
      orgId: input.orgId,
      markerKey: `event-attribution:${input.paymentId}`,
      reason: UNRESOLVED_ATTRIBUTION_REASON,
    })
    .onConflictDoUpdate({
      target: [transactionReconciliationSkipped.orgId, transactionReconciliationSkipped.markerKey],
      set: { lastSeenAt: sql`now()` },
    });

  const context = {
    action: "givebutter.event_attribution",
    extra: { ...input, reason: UNRESOLVED_ATTRIBUTION_REASON },
  };
  logWarning("Givebutter dues recorded without an event; needs admin attribution", context);
  logError(new Error(`Givebutter event attribution unresolved: ${UNRESOLVED_ATTRIBUTION_REASON}`), context);
}
