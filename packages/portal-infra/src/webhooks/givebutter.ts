import { verifyWebhookSignature } from "@prokizzle/givebutter-sdk";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Givebutter sends the webhook's secret itself in the `Signature` header. Compared in
 * constant time by @prokizzle/givebutter-sdk (ADR-140); an empty header or secret fails.
 */
export function verifyGivebutterSignature(_payload: string, signature: string, secret: string): boolean {
  return verifyWebhookSignature(signature, secret);
}

export function verifyCrowdedSignature(payload: string, signature: string, secret: string): boolean {
  if (!signature) return false;
  try {
    const expected = createHmac("sha256", secret).update(payload).digest("hex");
    return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}
