import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the payment query helpers before importing the router so
// the apiKeyAuth middleware and route handlers use our stubs (no real DB).
const validateApiKeyMock = vi.fn();
const listPaymentLedgerMock = vi.fn();
const getPaymentByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listPaymentLedger: listPaymentLedgerMock,
    getPaymentById: getPaymentByIdMock,
  };
});

const { paymentsRouter } = await import("../payments");
const { errorHandler } = await import("../../../middleware/error-handler");

paymentsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const PAYMENT_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

// Drizzle returns rows as a PLAIN ARRAY; each row carries the real columns.
function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PAYMENT_ID,
    givebutterTransactionId: "gb_txn_1",
    amount: "100.00",
    paymentMethod: "card",
    paymentStatus: "succeeded",
    paymentDate: "2026-01-02T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    userId: MEMBER_ID,
    refundedAt: null,
    orgId: ORG,
    crowdedIntentId: null,
    crowdedPaymentId: null,
    duesCollectionId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: a read-capable key. Individual tests override to restrict.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read"],
    plan: "free",
  });
});

describe("GET /payments", () => {
  it("lists the ledger scoped to the key's org and serializes the Payment shape", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([paymentRow()]);
    const res = await paymentsRouter.request("/payments", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{
      id: string;
      memberId: string;
      amount: string;
      type: string;
      provider: string | null;
      status: string;
      timestamp: string;
    }>;
    expect(body[0]).toEqual({
      id: PAYMENT_ID,
      memberId: MEMBER_ID,
      amount: "100.00",
      type: "payment",
      provider: "givebutter",
      status: "succeeded",
      timestamp: "2026-01-02T00:00:00Z",
    });
    // org comes from the validated key, not the request — org scoping.
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, {
      type: undefined,
      memberId: undefined,
      from: undefined,
      to: undefined,
      limit: undefined,
      offset: undefined,
    });
  });

  it("passes the type filter through", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([paymentRow({ duesCollectionId: "dc-1" })]);
    const res = await paymentsRouter.request("/payments?type=dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ type: string }>;
    expect(body[0].type).toBe("dues");
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ type: "dues" }));
  });

  it("passes the memberId filter through", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([]);
    const res = await paymentsRouter.request(`/payments?memberId=${MEMBER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ memberId: MEMBER_ID }));
  });

  it("passes the from/to date range through", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([]);
    const from = "2026-01-01T00:00:00Z";
    const to = "2026-02-01T00:00:00Z";
    const res = await paymentsRouter.request(`/payments?from=${from}&to=${to}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ from, to }));
  });

  it("serializes a null paymentDate row's timestamp from createdAt (effective timestamp)", async () => {
    // A row with no paymentDate falls back to createdAt for `timestamp`. The
    // ledger query filters/sorts on coalesce(paymentDate, createdAt), so such a
    // row is included in date filters based on its createdAt — exercised here by
    // a from/to range that brackets only the createdAt value.
    listPaymentLedgerMock.mockResolvedValueOnce([paymentRow({ paymentDate: null })]);
    const from = "2025-12-31T00:00:00Z";
    const to = "2026-01-02T00:00:00Z";
    const res = await paymentsRouter.request(`/payments?from=${from}&to=${to}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ timestamp: string | null }>;
    expect(body[0].timestamp).toBe("2026-01-01T00:00:00Z");
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ from, to }));
  });

  it("passes the limit/offset pagination params through", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([]);
    const res = await paymentsRouter.request("/payments?limit=10&offset=20", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ limit: 10, offset: 20 }));
  });

  it("infers the crowded provider when only a crowded id is set", async () => {
    listPaymentLedgerMock.mockResolvedValueOnce([
      paymentRow({ givebutterTransactionId: null, crowdedIntentId: "ci_1" }),
    ]);
    const res = await paymentsRouter.request("/payments", { headers: AUTH_HEADER });
    const body = (await res.json()) as Array<{ provider: string | null }>;
    expect(body[0].provider).toBe("crowded");
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["org:read"], plan: "free" });
    const res = await paymentsRouter.request("/payments", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listPaymentLedgerMock).not.toHaveBeenCalled();
  });
});

describe("GET /payments/:id", () => {
  it("returns a single payment scoped to org", async () => {
    getPaymentByIdMock.mockResolvedValueOnce(paymentRow());
    const res = await paymentsRouter.request(`/payments/${PAYMENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; provider: string };
    expect(body.id).toBe(PAYMENT_ID);
    expect(body.provider).toBe("givebutter");
    expect(getPaymentByIdMock).toHaveBeenCalledWith(PAYMENT_ID, ORG);
  });

  it("returns 404 when the payment isn't in the org", async () => {
    getPaymentByIdMock.mockResolvedValueOnce(undefined);
    const res = await paymentsRouter.request(`/payments/${PAYMENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["org:read"], plan: "free" });
    const res = await paymentsRouter.request(`/payments/${PAYMENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getPaymentByIdMock).not.toHaveBeenCalled();
  });
});
