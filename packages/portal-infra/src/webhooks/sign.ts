import { createHmac } from "node:crypto";

/**
 * Sign an outbound webhook body with HMAC-SHA256 over the raw JSON body
 * using the endpoint's per-endpoint `secret` (ADR-025).
 *
 * Returns the value for the `X-PlayaOS-Signature` header, formatted as
 * `sha256=<hex>` so receivers can identify the algorithm. The Edge Function
 * delivery worker mirrors this idiom in Deno's WebCrypto; keep them in sync.
 *
 * Never log `secret`.
 */
export function signWebhookBody(secret: string, rawBody: string): string {
  const hex = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `sha256=${hex}`;
}
