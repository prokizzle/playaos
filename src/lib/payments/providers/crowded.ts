export interface CrowdedWebhookPayload {
  event: string;
  crowded_intent_id?: string;
  crowded_payment_id?: string;
  external_reference?: string;
  amount?: number;
  chapter_id?: string;
  rejection_reason?: string;
}

/**
 * Appends ?external_reference=<profileId> to the Crowded checkout URL.
 * Crowded passes this field through to the webhook payload unchanged.
 */
export function buildPaymentUrl(baseUrl: string, profileId: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("external_reference", profileId);
  return url.toString();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extracts profileId from a Crowded webhook payload.
 * Returns null if absent or not a valid UUID (guards against malformed external_reference values).
 */
export function extractProfileId(payload: CrowdedWebhookPayload): string | null {
  const val = payload.external_reference;
  return val && UUID_RE.test(val) ? val : null;
}
