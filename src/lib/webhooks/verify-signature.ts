import { timingSafeEqual } from "node:crypto";

export function verifyGivebutterSignature(_payload: string, signature: string, secret: string): boolean {
  // Givebutter sends the secret directly in the signature header
  try {
    return timingSafeEqual(Buffer.from(signature), Buffer.from(secret));
  } catch {
    return false;
  }
}
