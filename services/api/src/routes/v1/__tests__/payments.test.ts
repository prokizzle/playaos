import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the payment query helpers before importing the router so
// the apiKeyAuth middleware and route handlers use our stubs (no real DB).
const validateApiKeyMock = vi.fn();
const listPaymentLedgerMock = vi.fn();
const getPaymentByIdMock = vi.fn();
const findOrganizationMock = vi.fn();
const getProfileByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    dbAdmin: {
      query: {
        organizations: {
          findFirst: findOrganizationMock,
        },
      },
    },
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listPaymentLedger: listPaymentLedgerMock,
    getPaymentById: getPaymentByIdMock,
    getProfileById: getProfileByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { paymentsRouter } = await import("../payments");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

paymentsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const PAYMENT_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
const ORIGINAL_GIVEBUTTER_PAGE_URL = process.env.GIVEBUTTER_PAGE_URL;
const ORIGINAL_CROWDED_PAYMENT_URL = process.env.CROWDED_PAYMENT_URL;

function containsValue(value: unknown, expected: unknown, seen = new WeakSet<object>()): boolean {
  if (Object.is(value, expected)) return true;
  if (typeof value !== "object" || value === null) return false;
  if (seen.has(value)) return false;

  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => containsValue(item, expected, seen));
  }

  return Object.values(value as Record<string, unknown>).some((item) => containsValue(item, expected, seen));
}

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
  asAdmin();
  process.env.GIVEBUTTER_PAGE_URL = "https://pay.example/givebutter?campaign=dues";
  process.env.CROWDED_PAYMENT_URL = "https://pay.example/crowded";
  // Default: a read-capable key. Individual tests override to restrict.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read"],
    plan: "free",
  });
  findOrganizationMock.mockResolvedValue({ financialProvider: "givebutter" });
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID });
});

afterEach(() => {
  if (ORIGINAL_GIVEBUTTER_PAGE_URL === undefined) {
    delete process.env.GIVEBUTTER_PAGE_URL;
  } else {
    process.env.GIVEBUTTER_PAGE_URL = ORIGINAL_GIVEBUTTER_PAGE_URL;
  }

  if (ORIGINAL_CROWDED_PAYMENT_URL === undefined) {
    delete process.env.CROWDED_PAYMENT_URL;
  } else {
    process.env.CROWDED_PAYMENT_URL = ORIGINAL_CROWDED_PAYMENT_URL;
  }
});

describe("POST /payments/page", () => {
  it("returns a Givebutter payment URL pre-identified with the member", async () => {
    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { provider: string; url: string; modalSupported: boolean };
    const url = new URL(body.url);
    expect(body.provider).toBe("givebutter");
    expect(body.modalSupported).toBe(true);
    expect(url.searchParams.get("campaign")).toBe("dues");
    expect(url.searchParams.get("utm_source")).toBe("playaos");
    expect(url.searchParams.get("playaos_member")).toBe(MEMBER_ID);
    expect(findOrganizationMock).toHaveBeenCalledOnce();
    const [orgQuery] = findOrganizationMock.mock.calls[0] as [{ columns?: unknown; where?: unknown }];
    expect(orgQuery.columns).toEqual({ financialProvider: true });
    expect(containsValue(orgQuery.where, ORG)).toBe(true);
    expect(getProfileByIdMock).toHaveBeenCalledWith(MEMBER_ID, ORG);
  });

  it("returns a Crowded payment URL pre-identified with the member", async () => {
    findOrganizationMock.mockResolvedValueOnce({ financialProvider: "crowded" });

    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { provider: string; url: string; modalSupported: boolean };
    const url = new URL(body.url);
    expect(body.provider).toBe("crowded");
    expect(body.modalSupported).toBe(false);
    expect(url.searchParams.get("external_reference")).toBe(MEMBER_ID);
    // Crowded URLs are not playaos-tagged — guard against a regression that adds it.
    expect(url.searchParams.get("utm_source")).toBeNull();
    // Same org-scope guarantee asserted for the Givebutter branch.
    expect(findOrganizationMock).toHaveBeenCalledOnce();
    const [orgQuery] = findOrganizationMock.mock.calls[0] as [{ columns?: unknown; where?: unknown }];
    expect(orgQuery.columns).toEqual({ financialProvider: true });
    expect(containsValue(orgQuery.where, ORG)).toBe(true);
    expect(getProfileByIdMock).toHaveBeenCalledWith(MEMBER_ID, ORG);
  });

  it("returns 422 without looking up the member when the org has no payment provider", async () => {
    findOrganizationMock.mockResolvedValueOnce({ financialProvider: null });

    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: "No payment provider configured for this organization",
      code: "NO_PROVIDER",
    });
    expect(getProfileByIdMock).not.toHaveBeenCalled();
  });

  it("returns 422 MISSING_CONFIG when the provider is set but its page URL env var is absent", async () => {
    // Provider is givebutter (default mock) but the page URL isn't configured.
    delete process.env.GIVEBUTTER_PAGE_URL;

    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "GIVEBUTTER_PAGE_URL not configured", code: "MISSING_CONFIG" });
  });

  it("returns 404 when the requested member is outside the key's org", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);

    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Member not found", code: "NOT_FOUND" });
    expect(getProfileByIdMock).toHaveBeenCalledWith(MEMBER_ID, ORG);
  });

  it("returns 403 without external lookups when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["org:read"], plan: "free" });

    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    expect(res.status).toBe(403);
    expect(findOrganizationMock).not.toHaveBeenCalled();
    expect(getProfileByIdMock).not.toHaveBeenCalled();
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

describe("GET /payments ledger and draft events (ADR-128, playa-0i3qp.11.127)", () => {
  it("returns a member's own payment under a draft event without naming the event", async () => {
    const draftId = "71717171-7171-4717-8717-717171717171";
    // Even if a ledger row ever carried its event, the Payment shape names no event.
    listPaymentLedgerMock.mockResolvedValueOnce([
      paymentRow({ eventId: draftId, event: { id: draftId, name: "Secret Draft", status: "draft" } }),
    ]);
    const res = await paymentsRouter.request("/payments", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<Record<string, unknown>>;
    expect(Object.keys(body[0] ?? {}).sort()).toEqual(
      ["amount", "id", "memberId", "provider", "status", "timestamp", "type"].sort(),
    );
    expect(JSON.stringify(body)).not.toContain(draftId);
    expect(JSON.stringify(body)).not.toContain("Secret Draft");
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

describe("member scoping (PLA-1195)", () => {
  it.each([
    ["GET", "/payments"],
    ["GET", `/payments/${PAYMENT_ID}`],
    ["POST", "/payments/page"],
  ])("%s %s returns 401 with an org key but no member token", async (method, path) => {
    const res = await paymentsRouter.request(path, {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: method === "POST" ? JSON.stringify({ memberId: MEMBER_ID }) : undefined,
    });
    expect(res.status).toBe(401);
    expect(listPaymentLedgerMock).not.toHaveBeenCalled();
    expect(getPaymentByIdMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member's ledger to their own rows", async () => {
    listPaymentLedgerMock.mockResolvedValue([]);
    await paymentsRouter.request("/payments", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listPaymentLedgerMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ memberId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member filters the ledger by someone else", async () => {
    const res = await paymentsRouter.request(`/payments?memberId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listPaymentLedgerMock).not.toHaveBeenCalled();
  });

  it("returns 404 (not the row) when a non-admin member fetches someone else's payment", async () => {
    getPaymentByIdMock.mockResolvedValue(paymentRow({ userId: OTHER_PROFILE_ID }));
    const res = await paymentsRouter.request(`/payments/${PAYMENT_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
  });

  it("returns a non-admin member's own payment", async () => {
    getPaymentByIdMock.mockResolvedValue(paymentRow({ userId: SELF_PROFILE_ID }));
    const res = await paymentsRouter.request(`/payments/${PAYMENT_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { memberId: string }).memberId).toBe(SELF_PROFILE_ID);
  });

  it("returns 403 when a non-admin member requests a payment page for someone else", async () => {
    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID }),
    });
    expect(res.status).toBe(403);
    expect(getProfileByIdMock).not.toHaveBeenCalled();
  });
});

describe("omitted memberId on POST /payments/page (PLA-1195)", () => {
  it("pre-identifies the acting member when memberId is omitted", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(getProfileByIdMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG);
    expect(new URL(((await res.json()) as { url: string }).url).searchParams.get("playaos_member")).toBe(
      SELF_PROFILE_ID,
    );
  });

  it("returns 400 when an admin omits memberId", async () => {
    const res = await paymentsRouter.request("/payments/page", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
