import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockVerify = vi.fn();
const mockProcessPayment = vi.fn();
const mockProcessTicket = vi.fn();
const mockProcessRefund = vi.fn();
const mockLogError = vi.fn();
const mockLogWarning = vi.fn();
const originalGivebutterWebhookSecret = process.env.GIVEBUTTER_WEBHOOK_SECRET;
const originalGivebutterApiToken = process.env.GIVEBUTTER_API_TOKEN;

vi.mock("@/lib/webhooks/verify-signature", () => ({
  buildWebhookSignatureFailureContext: vi.fn(() => ({
    correlationId: "test-correlation-id",
    provider: "givebutter",
    route: "/api/webhooks/givebutter",
  })),
  verifyGivebutterSignature: (...args: unknown[]) => mockVerify(...args),
}));

vi.mock("@/lib/webhooks/givebutter", async () => {
  // Keep the real Zod schemas so route validation matches production. Only
  // the side-effecting processors are mocked.
  const actual = await vi.importActual<typeof import("@/lib/webhooks/givebutter")>("@/lib/webhooks/givebutter");
  return {
    ...actual,
    processGivebutterPayment: (...args: unknown[]) => mockProcessPayment(...args),
    processGivebutterTicket: (...args: unknown[]) => mockProcessTicket(...args),
    processGivebutterRefundCreated: (...args: unknown[]) => mockProcessRefund(...args),
  };
});

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
  logInfo: vi.fn(),
}));

const { POST } = await import("./route");

function makeRequest(body: string | object): NextRequest {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("http://localhost/api/webhooks/givebutter", {
    method: "POST",
    headers: {
      signature: "test-signature",
      "Content-Type": "application/json",
    },
    body: text,
  }) as unknown as NextRequest;
}

function validPaymentBody() {
  return {
    event: "transaction.succeeded",
    data: {
      id: "txn_1",
      amount: 100,
      email: "user@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      payment_method: "card",
      status: "succeeded",
      created_at: "2026-05-22T00:00:00Z",
    },
  };
}

function validTicketBody() {
  return {
    event: "ticket.created",
    data: {
      id: "tix_1",
      name: "Ada Lovelace",
      email: "user@example.com",
      phone: "+15555550100",
      price: 250,
      title: "Base Dues",
      first_name: "Ada",
      last_name: "Lovelace",
      created_at: "2026-05-22T00:00:00Z",
      transaction_id: "txn_1",
    },
  };
}

function validRefundBody() {
  return {
    event: "refund.created",
    data: {
      id: 42,
      type: "refund",
      amount: 100,
      method: "card",
      reason: "duplicate",
      status: "succeeded",
      created_at: "2026-05-22T00:00:00Z",
      updated_at: "2026-05-22T00:00:00Z",
      transaction_id: 7,
    },
  };
}

describe("POST /api/webhooks/givebutter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GIVEBUTTER_WEBHOOK_SECRET = "test-secret";
    process.env.GIVEBUTTER_API_TOKEN = "test-token";
  });

  afterEach(() => {
    if (originalGivebutterWebhookSecret === undefined) {
      delete process.env.GIVEBUTTER_WEBHOOK_SECRET;
    } else {
      process.env.GIVEBUTTER_WEBHOOK_SECRET = originalGivebutterWebhookSecret;
    }
    if (originalGivebutterApiToken === undefined) {
      delete process.env.GIVEBUTTER_API_TOKEN;
    } else {
      process.env.GIVEBUTTER_API_TOKEN = originalGivebutterApiToken;
    }
  });

  it("returns 500 when GIVEBUTTER_WEBHOOK_SECRET is not configured", async () => {
    process.env.GIVEBUTTER_WEBHOOK_SECRET = "";
    const res = await POST(makeRequest(validPaymentBody()));
    expect(res.status).toBe(500);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("returns 500 when GIVEBUTTER_API_TOKEN is not configured", async () => {
    mockVerify.mockReturnValue(true);
    process.env.GIVEBUTTER_API_TOKEN = "";
    const res = await POST(makeRequest(validPaymentBody()));
    expect(res.status).toBe(500);
    expect(mockLogError).toHaveBeenCalledWith("GIVEBUTTER_API_TOKEN not configured", {
      action: "webhook:givebutter",
    });
  });

  it("returns 401 when the signature is invalid", async () => {
    mockVerify.mockReturnValue(false);
    const res = await POST(makeRequest(validPaymentBody()));
    expect(res.status).toBe(401);
    expect(mockProcessPayment).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: {
        correlationId: "test-correlation-id",
        provider: "givebutter",
        route: "/api/webhooks/givebutter",
      },
    });
  });

  it("returns 400 when the body is not valid JSON", async () => {
    mockVerify.mockReturnValue(true);
    const res = await POST(makeRequest("not-json{"));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Invalid JSON" });
    expect(mockProcessPayment).not.toHaveBeenCalled();
  });

  it("returns 400 when the payload is missing the event field", async () => {
    mockVerify.mockReturnValue(true);
    const res = await POST(makeRequest({ data: { id: "txn_1" } }));
    expect(res.status).toBe(400);
    expect(mockProcessPayment).not.toHaveBeenCalled();
  });

  it("returns 200 no-op for events we don't handle (no processor called)", async () => {
    mockVerify.mockReturnValue(true);
    const res = await POST(makeRequest({ event: "contact.updated", data: { id: "c_1" } }));
    // Givebutter retries 4xx/5xx, so unknown events must succeed silently.
    expect(res.status).toBe(200);
    expect(mockProcessPayment).not.toHaveBeenCalled();
    expect(mockProcessTicket).not.toHaveBeenCalled();
    expect(mockProcessRefund).not.toHaveBeenCalled();
  });

  it("returns 400 when transaction.succeeded payload is missing required fields", async () => {
    mockVerify.mockReturnValue(true);
    const malformed = {
      event: "transaction.succeeded",
      data: { id: "txn_1" }, // missing amount, email, first_name, etc.
    };
    const res = await POST(makeRequest(malformed));
    expect(res.status).toBe(400);
    expect(mockProcessPayment).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalled();
  });

  it("returns 400 when ticket.created has wrong primitive types", async () => {
    mockVerify.mockReturnValue(true);
    const malformed = {
      ...validTicketBody(),
      data: { ...validTicketBody().data, price: "not-a-number" },
    };
    const res = await POST(makeRequest(malformed));
    expect(res.status).toBe(400);
    expect(mockProcessTicket).not.toHaveBeenCalled();
  });

  it("returns 400 when refund.created has wrong primitive types", async () => {
    mockVerify.mockReturnValue(true);
    const malformed = {
      ...validRefundBody(),
      data: { ...validRefundBody().data, transaction_id: "not-a-number" },
    };
    const res = await POST(makeRequest(malformed));
    expect(res.status).toBe(400);
    expect(mockProcessRefund).not.toHaveBeenCalled();
  });

  it("returns 400 when refund.created has invalid timestamps", async () => {
    mockVerify.mockReturnValue(true);
    const malformed = {
      ...validRefundBody(),
      data: { ...validRefundBody().data, created_at: "not-a-date" },
    };
    const res = await POST(makeRequest(malformed));
    expect(res.status).toBe(400);
    expect(mockProcessRefund).not.toHaveBeenCalled();
  });

  it("calls processGivebutterPayment for a valid transaction.succeeded payload", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessPayment.mockResolvedValue(undefined);
    const body = validPaymentBody();
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessPayment).toHaveBeenCalledTimes(1);
    expect(mockProcessPayment).toHaveBeenCalledWith(expect.objectContaining(body), expect.any(String));
    expect(mockProcessTicket).not.toHaveBeenCalled();
    expect(mockProcessRefund).not.toHaveBeenCalled();
  });

  it("preserves extra Givebutter fields when passing a validated payload to the payment processor", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessPayment.mockResolvedValue(undefined);
    const body = {
      ...validPaymentBody(),
      data: {
        ...validPaymentBody().data,
        campaign_id: "campaign_123",
        transactions: [
          {
            id: "txn_child_1",
            amount: 100,
            line_items: [
              {
                type: "item",
                description: "Base dues",
                price: 100,
                discount: 0,
                total: 100,
                quantity: 1,
                sku: "base-dues",
              },
            ],
            processor_fee: 3.2,
          },
        ],
      },
    };
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessPayment).toHaveBeenCalledWith(expect.objectContaining(body), expect.any(String));
  });

  it("calls processGivebutterTicket for a valid ticket.created payload", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessTicket.mockResolvedValue(undefined);
    const body = validTicketBody();
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessTicket).toHaveBeenCalledTimes(1);
    expect(mockProcessTicket).toHaveBeenCalledWith(expect.objectContaining(body), expect.any(String));
  });

  it("calls processGivebutterRefundCreated for a valid refund.created payload", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessRefund.mockResolvedValue(undefined);
    const body = validRefundBody();
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessRefund).toHaveBeenCalledTimes(1);
    expect(mockProcessRefund).toHaveBeenCalledWith(expect.objectContaining(body), expect.any(String));
  });

  it("accepts ticket.created with description: null", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessTicket.mockResolvedValue(undefined);
    const body = {
      ...validTicketBody(),
      data: { ...validTicketBody().data, description: null },
    };
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessTicket).toHaveBeenCalledTimes(1);
    const passedPayload = mockProcessTicket.mock.calls[0][0];
    expect(passedPayload.data.description).toBeUndefined();
  });

  it("accepts transaction.succeeded with custom_fields: []", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessPayment.mockResolvedValue(undefined);
    const body = {
      ...validPaymentBody(),
      data: { ...validPaymentBody().data, custom_fields: [] },
    };
    const res = await POST(makeRequest(body));
    expect(res.status).toBe(200);
    expect(mockProcessPayment).toHaveBeenCalledTimes(1);
    const passedPayload = mockProcessPayment.mock.calls[0][0];
    expect(passedPayload.data.custom_fields).toBeUndefined();
  });

  it("returns 500 when a processor throws", async () => {
    mockVerify.mockReturnValue(true);
    mockProcessPayment.mockRejectedValue(new Error("downstream boom"));
    const res = await POST(makeRequest(validPaymentBody()));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Processing failed" });
    expect(mockLogError).toHaveBeenCalled();
  });
});
