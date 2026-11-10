import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET } = await import("./route");

function makeRequest(): NextRequest {
  return new Request("http://localhost/api/member/payments", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const mockPayment = {
  id: "pay-1",
  amount: 500,
  payment_method: "card",
  payment_status: "succeeded",
  givebutter_transaction_id: "gb-123",
  payment_date: "2024-01-15",
  created_at: "2024-01-15T12:00:00Z",
};

function makeFromMock({
  paymentStatus = { amount_owed: 500, amount_paid: 0, payment_status: "unpaid" },
  payments = [mockPayment],
  paymentsError = null,
}: {
  paymentStatus?: Record<string, unknown> | null;
  payments?: (typeof mockPayment)[];
  paymentsError?: Record<string, unknown> | null;
} = {}) {
  return vi.fn((table: string) => {
    if (table === "user_payment_status") {
      return {
        select: () => ({ eq: () => ({ single: () => ({ data: paymentStatus, error: null }) }) }),
      };
    }
    if (table === "payments") {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({ data: payments, error: paymentsError }),
          }),
        }),
      };
    }
    return {};
  });
}

function mockAuth(fromFn = makeFromMock()) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: fromFn } as any,
    error: null,
  });
}

describe("GET /api/member/payments", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns payment history on success", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.history).toHaveLength(1);
    expect(body.history[0].id).toBe("pay-1");
    expect(body.history[0].amount).toBe(500);
    expect(body.history[0].transactionId).toBe("gb-123");
  });

  it("includes remaining amount when status is not paid (line 56 !== branch)", async () => {
    mockAuth(makeFromMock({ paymentStatus: { amount_owed: 500, amount_paid: 100, payment_status: "unpaid" } }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.status.remaining).toBe(400); // 500 - 100
    expect(body.status.paymentStatus).toBe("unpaid");
  });

  it("sets remaining to 0 when status is paid (line 56 === 'paid' branch)", async () => {
    mockAuth(makeFromMock({ paymentStatus: { amount_owed: 500, amount_paid: 500, payment_status: "paid" } }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.status.remaining).toBe(0);
    expect(body.status.paymentStatus).toBe("paid");
  });

  it("returns null status when paymentStatus row not found (line 51 ternary false branch)", async () => {
    mockAuth(makeFromMock({ paymentStatus: null }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.status).toBeNull();
  });

  it("returns empty history when payments is null (line 61 || branch)", async () => {
    mockAuth(makeFromMock({ payments: [] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.history).toEqual([]);
  });

  it("returns null paymentUrl when GIVEBUTTER_CAMPAIGN_URL is not set (line 70 || branch)", async () => {
    delete process.env.GIVEBUTTER_CAMPAIGN_URL;
    mockAuth();
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.paymentUrl).toBeNull();
  });

  it("returns paymentUrl when GIVEBUTTER_CAMPAIGN_URL is set (line 70 || true branch)", async () => {
    process.env.GIVEBUTTER_CAMPAIGN_URL = "https://givebutter.com/test";
    mockAuth();
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.paymentUrl).toBe("https://givebutter.com/test");
    delete process.env.GIVEBUTTER_CAMPAIGN_URL;
  });

  it("returns 500 when paymentsError is set (line 42-43 throw)", async () => {
    mockAuth(makeFromMock({ paymentsError: { message: "query failed" } }));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch payment data" });
  });

  it("covers || 0 fallbacks when amount_owed and amount_paid are null (lines 57-61)", async () => {
    mockAuth(makeFromMock({ paymentStatus: { amount_owed: null, amount_paid: null, payment_status: "unpaid" } }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.status.remaining).toBe(0); // null || 0 - null || 0 = 0
  });

  it("returns 500 when an unexpected error is thrown (catch block)", async () => {
    const throwingFrom = vi.fn().mockImplementation(() => {
      throw new Error("DB connection lost");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: throwingFrom } as any,
      error: null,
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });
});
