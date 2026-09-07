import { Webhook } from "svix";

/**
 * Verify a Resend webhook delivery (Svix-format: svix-id/svix-timestamp/svix-signature
 * headers, timestamp-tolerance + replay protection handled by the svix SDK) and return
 * the parsed body on success, or null on a bad/missing signature.
 */
export function verifyResendWebhook(
  payload: string,
  headers: { "svix-id": string; "svix-timestamp": string; "svix-signature": string },
  secret: string,
): unknown | null {
  try {
    // svix 2.x verify() returns undefined; it no longer parses/returns the body.
    new Webhook(secret).verify(payload, headers);
    return JSON.parse(payload) as unknown;
  } catch {
    return null;
  }
}
