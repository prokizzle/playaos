import { describe, expect, it } from "vitest";

import { verifyCrowdedSignature } from "../verify-signature";
import { createHmac } from "node:crypto";

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

describe("verifyCrowdedSignature", () => {
  const secret = "test-webhook-secret";
  const payload = '{"event":"payment.succeeded"}';

  it("returns true for valid HMAC-SHA256 signature", () => {
    const sig = sign(payload, secret);
    expect(verifyCrowdedSignature(payload, sig, secret)).toBe(true);
  });

  it("returns false for wrong signature", () => {
    expect(verifyCrowdedSignature(payload, "bad-sig", secret)).toBe(false);
  });

  it("returns false for empty signature", () => {
    expect(verifyCrowdedSignature(payload, "", secret)).toBe(false);
  });

  it("returns false for tampered payload", () => {
    const sig = sign(payload, secret);
    expect(verifyCrowdedSignature('{"event":"payment.failed"}', sig, secret)).toBe(false);
  });
});
