import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyGivebutterSignature(_payload: string, signature: string, secret: string): boolean {
  // Givebutter sends the secret directly in the signature header
  try {
    return timingSafeEqual(Buffer.from(signature), Buffer.from(secret));
  } catch {
    return false;
  }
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
