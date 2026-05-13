import { describe, expect, it } from "vitest";

import { verifyCrowdedSignature, verifyGivebutterSignature } from "../verify-signature";
import { createHmac } from "node:crypto";

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

describe("verifyCrowdedSignature", () => {
  const testHmacInput = "crowded-test-fixture-not-a-secret";
  const payload = '{"event":"payment.succeeded"}';

  it("returns true for valid HMAC-SHA256 signature", () => {
    const sig = sign(payload, testHmacInput);
    expect(verifyCrowdedSignature(payload, sig, testHmacInput)).toBe(true);
  });

  it("returns false for wrong signature", () => {
    expect(verifyCrowdedSignature(payload, "bad-sig", testHmacInput)).toBe(false);
  });

  it("returns false for empty signature", () => {
    expect(verifyCrowdedSignature(payload, "", testHmacInput)).toBe(false);
  });

  it("returns false when signature is invalid hex", () => {
    expect(verifyCrowdedSignature(payload, "not-hex-!!!", testHmacInput)).toBe(false);
  });

  it("returns false for tampered payload", () => {
    const sig = sign(payload, testHmacInput);
    expect(verifyCrowdedSignature('{"event":"payment.failed"}', sig, testHmacInput)).toBe(false);
  });
});

describe("verifyGivebutterSignature", () => {
  it("returns true when signature matches secret bytes", () => {
    const testHmacInput = "gb-signing-test-fixture-not-real";
    expect(verifyGivebutterSignature("{}", testHmacInput, testHmacInput)).toBe(true);
  });

  it("returns false when signature does not match", () => {
    expect(verifyGivebutterSignature("{}", "wrong", "secret")).toBe(false);
  });

  it("returns false if comparison throws", () => {
    expect(verifyGivebutterSignature("{}", "short", "much-longer-secret-value")).toBe(false);
  });
});
