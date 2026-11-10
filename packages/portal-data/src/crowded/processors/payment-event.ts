import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../types";

/**
 * Narrow an envelope to a collect.payment.succeeded event the processor can read. It validates
 * every field the processor reads, so a malformed but signed payload acks once instead of
 * 500-looping. A malformed timestamp would reach the Date.UTC-derived writes (member_add_ons.year
 * is NOT NULL), so it is refused here too. The queue re-run (playa-0i3qp.11.69) uses it as well.
 */
export function isCrowdedPaymentSucceededEvent(
  event: CrowdedWebhookEventEnvelope,
): event is CrowdedWebhookEventEnvelope<CrowdedPaymentEventData> {
  if (event.eventType !== "collect.payment.succeeded") return false;
  if (typeof event.context?.chapterId !== "string") return false;
  if (!event.timestamp || Number.isNaN(Date.parse(event.timestamp))) return false;
  const data = event.data as Record<string, unknown> | undefined;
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
