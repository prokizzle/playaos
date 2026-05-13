import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

const crowdedHandlers = vi.hoisted(() => ({
  processCrowdedPaymentSucceeded: vi.fn(),
  processCrowdedPaymentFailed: vi.fn(),
  processCrowdedRefundProcessed: vi.fn(),
  processCrowdedApplicationApproved: vi.fn(),
  processCrowdedApplicationRejected: vi.fn(),
}));

vi.mock("@/lib/webhooks/crowded", () => crowdedHandlers);

vi.mock("@/lib/payments/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/payments/providers")>();
  return {
    ...actual,
    extractCrowdedProfileId: vi.fn(() => "profile-from-payload"),
  };
});

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

// Test-only HMAC fixture — not a production secret. NOSONAR typescript:S6437
const WEBHOOK_TEST_SIGNING_MATERIAL = "plv0-crowded-webhook-route-tests-only-fixture"; // NOSONAR typescript:S6437

function makeRequest(body: string, overrideSignature?: string) {
  const sig = overrideSignature ?? createHmac("sha256", WEBHOOK_TEST_SIGNING_MATERIAL).update(body).digest("hex"); // NOSONAR typescript:S6437
  return new NextRequest("http://localhost/api/webhooks/crowded", {
    method: "POST",
    body,
    headers: {
      "x-crowded-signature": sig,
      "content-type": "application/json",
    },
  });
}

function makeJsonRequest(body: object, overrideSignature?: string) {
  return makeRequest(JSON.stringify(body), overrideSignature);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CROWDED_WEBHOOK_SECRET", WEBHOOK_TEST_SIGNING_MATERIAL);
  crowdedHandlers.processCrowdedPaymentSucceeded.mockResolvedValue(undefined);
  crowdedHandlers.processCrowdedPaymentFailed.mockResolvedValue(undefined);
  crowdedHandlers.processCrowdedRefundProcessed.mockResolvedValue(undefined);
  crowdedHandlers.processCrowdedApplicationApproved.mockResolvedValue(undefined);
  crowdedHandlers.processCrowdedApplicationRejected.mockResolvedValue(undefined);
});

describe("POST /api/webhooks/crowded", () => {
  it("returns 401 for invalid signature", async () => {
    const { POST } = await import("../route");
    const req = makeJsonRequest({ event: "payment.succeeded" }, "bad-sig");
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 200 for payment.succeeded with required IDs and forwards profile id", async () => {
    const { POST } = await import("../route");
    const req = makeJsonRequest({
      event: "payment.succeeded",
      crowded_intent_id: "intent-1",
      crowded_payment_id: "pay-1",
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedPaymentSucceeded).toHaveBeenCalledWith({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "pay-1",
      profileId: "profile-from-payload",
    });
  });

  it("returns 200 without calling processor when payment.succeeded is missing intent or payment id", async () => {
    const { POST } = await import("../route");
    const res = await POST(makeJsonRequest({ event: "payment.succeeded", crowded_intent_id: "i1" }));
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedPaymentSucceeded).not.toHaveBeenCalled();
  });

  it("returns 200 without processor when payment.failed has no intent id", async () => {
    const { POST } = await import("../route");
    const res = await POST(makeJsonRequest({ event: "payment.failed" }));
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedPaymentFailed).not.toHaveBeenCalled();
  });

  it("invokes payment.failed processor with intent and optional payment id", async () => {
    const { POST } = await import("../route");
    const res = await POST(
      makeJsonRequest({
        event: "payment.failed",
        crowded_intent_id: "intent-f",
        crowded_payment_id: "pay-f",
      }),
    );
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedPaymentFailed).toHaveBeenCalledWith({
      crowdedIntentId: "intent-f",
      crowdedPaymentId: "pay-f",
    });
  });

  it("returns 200 without processor when refund.processed has no intent id", async () => {
    const { POST } = await import("../route");
    const res = await POST(makeJsonRequest({ event: "refund.processed" }));
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedRefundProcessed).not.toHaveBeenCalled();
  });

  it("invokes refund.processed processor", async () => {
    const { POST } = await import("../route");
    await POST(
      makeJsonRequest({
        event: "refund.processed",
        crowded_intent_id: "intent-r",
        crowded_payment_id: "pay-r",
      }),
    );
    expect(crowdedHandlers.processCrowdedRefundProcessed).toHaveBeenCalledWith({
      crowdedIntentId: "intent-r",
      crowdedPaymentId: "pay-r",
    });
  });

  it("returns 200 without processor when application.approved has no chapter_id", async () => {
    const { POST } = await import("../route");
    await POST(makeJsonRequest({ event: "application.approved" }));
    expect(crowdedHandlers.processCrowdedApplicationApproved).not.toHaveBeenCalled();
  });

  it("invokes application.approved processor", async () => {
    const { POST } = await import("../route");
    await POST(makeJsonRequest({ event: "application.approved", chapter_id: "ch-1" }));
    expect(crowdedHandlers.processCrowdedApplicationApproved).toHaveBeenCalledWith({
      crowdedChapterId: "ch-1",
    });
  });

  it("returns 200 without processor when application.rejected has no chapter_id", async () => {
    const { POST } = await import("../route");
    await POST(makeJsonRequest({ event: "application.rejected" }));
    expect(crowdedHandlers.processCrowdedApplicationRejected).not.toHaveBeenCalled();
  });

  it("invokes application.rejected processor with rejection reason", async () => {
    const { POST } = await import("../route");
    await POST(
      makeJsonRequest({
        event: "application.rejected",
        chapter_id: "ch-2",
        rejection_reason: "Full",
      }),
    );
    expect(crowdedHandlers.processCrowdedApplicationRejected).toHaveBeenCalledWith({
      crowdedChapterId: "ch-2",
      rejectionReason: "Full",
    });
  });

  it("returns 200 for unknown event type", async () => {
    const { POST } = await import("../route");
    const res = await POST(makeJsonRequest({ event: "unknown.type" }));
    expect(res.status).toBe(200);
    expect(crowdedHandlers.processCrowdedPaymentSucceeded).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON body", async () => {
    const { POST } = await import("../route");
    const res = await POST(makeRequest("{ not json"));
    expect(res.status).toBe(400);
  });

  it("returns 500 if CROWDED_WEBHOOK_SECRET not set", async () => {
    vi.stubEnv("CROWDED_WEBHOOK_SECRET", "");
    const { POST } = await import("../route");
    const req = makeJsonRequest({ event: "payment.succeeded" });
    const res = await POST(req);
    expect(res.status).toBe(500);
  });

  it("returns 500 when a handler throws", async () => {
    crowdedHandlers.processCrowdedPaymentSucceeded.mockRejectedValueOnce(new Error("boom"));
    const { POST } = await import("../route");
    const res = await POST(
      makeJsonRequest({
        event: "payment.succeeded",
        crowded_intent_id: "i",
        crowded_payment_id: "p",
      }),
    );
    expect(res.status).toBe(500);
  });
});
