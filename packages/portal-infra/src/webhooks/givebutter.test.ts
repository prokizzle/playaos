import { describe, expect, it } from "vitest";

import { verifyCrowdedSignature, verifyGivebutterSignature } from "./givebutter";
import { createHmac } from "node:crypto";

describe("verifyGivebutterSignature", () => {
  it("accepts the configured webhook secret when Givebutter sends it as the signature", () => {
    expect(verifyGivebutterSignature("{}", "webhook-secret", "webhook-secret")).toBe(true);
  });

  it("rejects a different signature", () => {
    expect(verifyGivebutterSignature("{}", "webhook-secreu", "webhook-secret")).toBe(false);
  });

  it("rejects signatures with a different byte length without throwing", () => {
    expect(verifyGivebutterSignature("{}", "short", "webhook-secret")).toBe(false);
  });

  it("rejects an empty signature even when the stored secret is empty", () => {
    expect(verifyGivebutterSignature("{}", "", "")).toBe(false);
  });
});

describe("verifyCrowdedSignature", () => {
  it("accepts a valid HMAC-SHA256 signature for the raw payload", () => {
    const payload = JSON.stringify({ event: "payment.created", id: "evt_1" });
    const secret = "crowded-secret";
    const signature = createHmac("sha256", secret).update(payload).digest("hex");

    expect(verifyCrowdedSignature(payload, signature, secret)).toBe(true);
  });

  it("rejects an empty signature", () => {
    expect(verifyCrowdedSignature("{}", "", "crowded-secret")).toBe(false);
  });

  it("rejects a signature for a tampered payload", () => {
    const secret = "crowded-secret";
    const signature = createHmac("sha256", secret).update('{"amount":100}').digest("hex");

    expect(verifyCrowdedSignature('{"amount":200}', signature, secret)).toBe(false);
  });

  it("rejects a malformed hex signature without throwing", () => {
    expect(verifyCrowdedSignature("{}", "not-a-hex-signature", "crowded-secret")).toBe(false);
  });
});
