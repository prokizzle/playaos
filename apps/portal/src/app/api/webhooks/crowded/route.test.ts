import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockOrgFindFirst = vi.hoisted(() => vi.fn());
const mockVerifyCrowdedSignature = vi.hoisted(() => vi.fn());
const mockProcessCrowdedPayment = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...args: unknown[]) => mockOrgFindFirst(...args) },
    },
  },
}));

vi.mock("@playa-os/portal-infra/webhooks/givebutter", () => ({
  verifyCrowdedSignature: (...args: unknown[]) => mockVerifyCrowdedSignature(...args),
}));

const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: vi.fn(),
  logError: mockLogError,
}));

vi.mock("@playa-os/portal-data/crowded/processors/process-payment", () => ({
  processCrowdedPayment: (...args: unknown[]) => mockProcessCrowdedPayment(...args),
  CONTACT_NOT_FOUND_ERROR: "Profile not found for Crowded contact",
  PAYMENT_ORG_MISMATCH_ERROR: "Payment belongs to a different org",
  INVALID_PAYLOAD_ERROR: "Invalid webhook payload",
  INTENT_ALREADY_PAID_ERROR: "Crowded intent already completed by another payment",
}));

import { POST } from "./route";

function makeRequest(body: unknown, signature = "sha256=test-sig"): NextRequest {
  return new Request("https://api.playaos.app/api/webhooks/crowded", {
    method: "POST",
    headers: { "x-webhook-signature": signature },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const paymentEvent = {
  eventId: "evt-1",
  eventType: "collect.payment.succeeded",
  version: "1.0",
  timestamp: "2026-08-13T12:00:00.000Z",
  context: { partnerId: "partner-1", organizationId: "crowded-org-1", chapterId: "chapter-1" },
  data: {
    paymentId: "cw-payment-1",
    intentId: "cw-intent-1",
    collectionId: "cw-collection-1",
    contactId: "cw-contact-1",
    amount: 5000,
    fee: 0,
    method: "card",
    status: "succeeded",
  },
};

const batchBody = { batchId: "batch-1", count: 1, events: [paymentEvent] };

describe("POST /api/webhooks/crowded", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CROWDED_WEBHOOK_SECRET", "test-secret");
    mockVerifyCrowdedSignature.mockReturnValue(true);
    mockOrgFindFirst.mockResolvedValue({ id: "org-1" });
    mockProcessCrowdedPayment.mockResolvedValue({ success: true, userId: "profile-1" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects when CROWDED_WEBHOOK_SECRET is not configured", async () => {
    vi.stubEnv("CROWDED_WEBHOOK_SECRET", "");
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(401);
    expect(mockVerifyCrowdedSignature).not.toHaveBeenCalled();
  });

  it("rejects an invalid signature", async () => {
    mockVerifyCrowdedSignature.mockReturnValue(false);
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(401);
  });

  it("strips the sha256= prefix before verifying", async () => {
    await POST(makeRequest(batchBody, "sha256=abc123"));
    expect(mockVerifyCrowdedSignature).toHaveBeenCalledWith(expect.any(String), "abc123", "test-secret");
  });

  it("rejects invalid JSON", async () => {
    const req = new Request("https://api.playaos.app/api/webhooks/crowded", {
      method: "POST",
      headers: { "x-webhook-signature": "sha256=test-sig" },
      body: "not json",
    }) as unknown as NextRequest;
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("rejects a payload that is not a batch envelope", async () => {
    const res = await POST(makeRequest({ foo: "bar" }));
    expect(res.status).toBe(400);
  });

  it("processes a collect.payment.succeeded event for the resolved org", async () => {
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).toHaveBeenCalledWith(expect.anything(), paymentEvent, "org-1");
  });

  it("acks and skips an event for an unresolvable chapterId, without calling the processor", async () => {
    mockOrgFindFirst.mockResolvedValue(undefined);
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("ignores an unhandled event type without calling the processor", async () => {
    const otherEvent = { ...paymentEvent, eventType: "collect.payment.failed" };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [otherEvent] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("acks a non-retryable processor error (e.g. contact not found)", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({ success: false, error: "Profile not found for Crowded contact" });
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
  });

  it("acks INVALID_PAYLOAD_ERROR from the processor (defense-in-depth, not just retryable)", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({ success: false, error: "Invalid webhook payload" });
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
  });

  it("acks a second payment on an already-completed intent (playa-0i3qp.11.68): a retry cannot fix it", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({
      success: false,
      error: "Crowded intent already completed by another payment",
    });
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
  });

  it("acks an unattributed payment with 200 and lists it in the body, never retrying", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({ success: true, userId: "p-1", unattributed: "ledgerless_add_on" });
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      received: true,
      batchId: "batch-1",
      unattributed: [{ eventId: paymentEvent.eventId, reason: "ledgerless_add_on" }],
    });
  });

  it("omits unattributed from the body when every payment was credited", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({ success: true, userId: "p-1" });
    const res = await POST(makeRequest(batchBody));
    expect(await res.json()).toEqual({ received: true, batchId: "batch-1" });
  });

  it("returns 500 (retry the batch) on a retryable processor failure", async () => {
    mockProcessCrowdedPayment.mockResolvedValue({ success: false, error: "Payment processing failed" });
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(500);
  });

  it("acks a malformed payment.succeeded event (missing fields) without calling the processor", async () => {
    const malformed = { ...paymentEvent, data: { paymentId: "cw-payment-1" } };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [malformed] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("acks a malformed timestamp without calling the processor", async () => {
    const badTimestamp = { ...paymentEvent, timestamp: "not-a-date" };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [badTimestamp] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("acks a non-positive/NaN amount without calling the processor", async () => {
    const badAmount = { ...paymentEvent, data: { ...paymentEvent.data, amount: Number.NaN } };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [badAmount] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("acks an event missing context.chapterId without calling the processor", async () => {
    const noChapter = { ...paymentEvent, context: { ...paymentEvent.context, chapterId: undefined } };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [noChapter] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("acks a non-object entry in the events array without crashing", async () => {
    const res = await POST(makeRequest({ batchId: "batch-1", count: 1, events: [null] }));
    expect(res.status).toBe(200);
    expect(mockProcessCrowdedPayment).not.toHaveBeenCalled();
  });

  it("logs and retries the batch (500) when org resolution throws", async () => {
    mockOrgFindFirst.mockRejectedValue(new Error("DB connection failed"));
    const res = await POST(makeRequest(batchBody));
    expect(res.status).toBe(500);
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "webhook:crowded" }),
    );
  });

  it("caches the org lookup across events sharing the same chapterId", async () => {
    const secondEvent = {
      ...paymentEvent,
      eventId: "evt-2",
      data: { ...paymentEvent.data, paymentId: "cw-payment-2" },
    };
    const res = await POST(makeRequest({ batchId: "batch-1", count: 2, events: [paymentEvent, secondEvent] }));
    expect(res.status).toBe(200);
    expect(mockOrgFindFirst).toHaveBeenCalledTimes(1);
    expect(mockProcessCrowdedPayment).toHaveBeenCalledTimes(2);
  });
});
