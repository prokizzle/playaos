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
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import { flagPaymentMarker, paymentMarkerKey, resolvePaymentMarker } from "../../payments/attribution-markers";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

export const UNRESOLVED_ATTRIBUTION_REASON = "event_attribution_unresolved";

export interface UnresolvedAttribution {
  orgId: string;
  paymentId: string;
  campaignId: string | null;
}

/**
 * Idempotent per payment (`flagPaymentMarker`): a redelivery bumps last_seen_at, and reopens the
 * marker unless an admin dismissed it for this reason. Same shape as the ticket activation marker,
 * plus a warning and a Sentry event.
 */
export async function flagUnresolvedAttribution(tx: Tx, input: UnresolvedAttribution): Promise<void> {
  await flagPaymentMarker(tx, {
    orgId: input.orgId,
    markerKey: paymentMarkerKey("event-attribution", input.paymentId),
    reason: UNRESOLVED_ATTRIBUTION_REASON,
  });

  const context = {
    action: "givebutter.event_attribution",
    extra: { ...input, reason: UNRESOLVED_ATTRIBUTION_REASON },
  };
  logWarning("Givebutter dues recorded without an event; needs admin attribution", context);
  logError(new Error(`Givebutter event attribution unresolved: ${UNRESOLVED_ATTRIBUTION_REASON}`), context);
}

/** The campaign now attributes the payment: close its marker (playa-0i3qp.11.69). */
export function resolveUnresolvedAttribution(tx: Tx, orgId: string, paymentId: string): Promise<void> {
  return resolvePaymentMarker(tx, orgId, paymentMarkerKey("event-attribution", paymentId));
}
