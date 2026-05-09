import { describe, expect, it } from "vitest";

import type { CrowdedWebhookPayload } from "./crowded";
import { buildPaymentUrl, extractProfileId } from "./crowded";

describe("buildPaymentUrl", () => {
  it("appends external_reference to a bare URL", () => {
    const result = buildPaymentUrl("https://crowded.com/pay/abc", "prof-1");
    expect(new URL(result).searchParams.get("external_reference")).toBe("prof-1");
  });

  it("preserves pre-existing query params", () => {
    const result = buildPaymentUrl("https://crowded.com/pay/abc?promo=X", "prof-1");
    const params = new URL(result).searchParams;
    expect(params.get("promo")).toBe("X");
    expect(params.get("external_reference")).toBe("prof-1");
  });

  it("URL-encodes profileId special characters", () => {
    const result = buildPaymentUrl("https://crowded.com/pay/abc", "prof id+1");
    expect(new URL(result).searchParams.get("external_reference")).toBe("prof id+1");
  });
});

const VALID_UUID = "11111111-2222-4333-8444-555555555555";

describe("extractProfileId", () => {
  it("returns external_reference when it is a valid UUID", () => {
    const payload: CrowdedWebhookPayload = { event: "payment.succeeded", external_reference: VALID_UUID };
    expect(extractProfileId(payload)).toBe(VALID_UUID);
  });

  it("returns null when external_reference is absent", () => {
    const payload: CrowdedWebhookPayload = { event: "payment.succeeded" };
    expect(extractProfileId(payload)).toBeNull();
  });

  it("returns null for non-UUID external_reference (guards DB writes)", () => {
    const payload: CrowdedWebhookPayload = { event: "payment.succeeded", external_reference: "not-a-uuid" };
    expect(extractProfileId(payload)).toBeNull();
  });

  it("returns null for empty external_reference", () => {
    const payload: CrowdedWebhookPayload = { event: "payment.succeeded", external_reference: "" };
    expect(extractProfileId(payload)).toBeNull();
  });
});
