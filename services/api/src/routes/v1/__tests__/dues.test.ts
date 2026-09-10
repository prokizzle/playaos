import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so apiKeyAuth uses our stub and the
// handler calls our getDuesStatus stub instead of the real DB.
const validateApiKeyMock = vi.fn();
const getDuesStatusMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getDuesStatus: getDuesStatusMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { duesRouter } = await import("../dues");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { decodeCursor, encodeCursor } = await import("../../../lib/cursor");

duesRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "55555555-5555-4555-8555-555555555555";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function duesRow(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER_ID,
    year: 2026,
    paymentStatus: "paid",
    amountOwed: "100",
    amountPaid: "100",
    balance: "0",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["dues:read"],
    plan: "free",
  });
});

describe("GET /dues", () => {
  it("returns a { data, nextCursor } envelope", async () => {
    getDuesStatusMock.mockResolvedValue([duesRow()]);
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ data: [duesRow()], nextCursor: null });
  });

  it("nextCursor is null on the last page (fewer than limit+1 rows)", async () => {
    getDuesStatusMock.mockResolvedValue([duesRow(), duesRow({ year: 2025 })]);
    const res = await duesRouter.request("/dues?limit=2", { headers: AUTH_HEADER });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.nextCursor).toBeNull();
  });

  it("emits a nextCursor and trims the +1 row when more pages exist", async () => {
    // Handler asks for limit+1 (=3); the extra row signals another page.
    getDuesStatusMock.mockResolvedValue([duesRow(), duesRow({ year: 2025 }), duesRow({ year: 2024 })]);
    const res = await duesRouter.request("/dues?limit=2", { headers: AUTH_HEADER });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.nextCursor).not.toBeNull();
    expect(decodeCursor(body.nextCursor)).toBe(2);
    // DB was queried with limit+1 and offset 0.
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 3, offset: 0 }));
  });

  it("passes the paymentStatus filter through to the query", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues?paymentStatus=unpaid", { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ paymentStatus: "unpaid" }));
  });

  it("decodes the cursor into the query offset", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request(`/dues?limit=10&cursor=${encodeCursor(20)}`, { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 11, offset: 20 }));
  });

  it("rejects an unknown paymentStatus value with 400", async () => {
    const res = await duesRouter.request("/dues?paymentStatus=bogus", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("rejects a malformed cursor with 400", async () => {
    const res = await duesRouter.request("/dues?cursor=not-a-cursor", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("returns 403 without the dues:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: [],
      plan: "free",
    });
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("member scoping (PLA-1195)", () => {
  it("returns 401 with an org key but no member token — the unscoped call fails, it does not over-fetch", async () => {
    const res = await duesRouter.request("/dues", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member to their own userId even when none is requested", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member asks for someone else's dues", async () => {
    const res = await duesRouter.request(`/dues?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ userId: undefined }));
  });
});
