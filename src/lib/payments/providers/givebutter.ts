import type { GivebutterPayload } from "@/lib/webhooks/givebutter";

/**
 * Appends ?utm_source=playaos&playaos_member=<profileId> to the Givebutter page URL.
 * Givebutter passes custom query params through to the webhook payload's custom_fields.
 */
export function buildPaymentUrl(baseUrl: string, profileId: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("utm_source", "playaos");
  url.searchParams.set("playaos_member", profileId);
  return url.toString();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extracts profileId from a Givebutter webhook payload.
 * Returns null if absent, empty, or not a valid UUID (guards against malformed playaos_member values).
 */
export function extractProfileId(payload: GivebutterPayload): string | null {
  const val = payload.data.custom_fields?.playaos_member;
  return val && UUID_RE.test(val) ? val : null;
}
