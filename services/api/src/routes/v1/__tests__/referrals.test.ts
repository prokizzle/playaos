import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so the apiKeyAuth middleware
// and the route handlers use our stubs instead of hitting the real DB.
const validateApiKeyMock = vi.fn();
const createReferralMock = vi.fn();
const listReferralsMock = vi.fn();
const getReferralByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    createReferral: createReferralMock,
    listReferrals: listReferralsMock,
    getReferralById: getReferralByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { referralsRouter } = await import("../referrals");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

// Mirror app-level error handling so middleware-thrown errors (Forbidden,
// Unauthenticated) map to status codes instead of bubbling as 500.
referralsRouter.onError(errorHandler);

// Valid v4 UUIDs (version nibble 4, variant nibble 8-b) — zod-openapi's
// uuid() uses a strict pattern, so all-same-digit placeholders won't pass.
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const KEY_ID = "22222222-2222-4222-8222-222222222222";
const REFERRAL_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
const JSON_HEADER = { ...AUTH_HEADER, "Content-Type": "application/json" };

function referralRow(overrides: Record<string, unknown> = {}) {
  return {
    id: REFERRAL_ID,
    referrerId: MEMBER_ID,
    referredEmail: "friend@example.com",
    referredName: "Friendly Friend",
    status: "pending",
    createdAt: "2026-01-01T00:00:00.000Z",
    orgId: ORG_ID,
    ...overrides,
  };
}

beforeEach(() => {
  asAdmin();
  validateApiKeyMock.mockReset();
  createReferralMock.mockReset();
  listReferralsMock.mockReset();
  getReferralByIdMock.mockReset();
  // Default: a key with both read + write member scopes.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: KEY_ID,
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("POST /members/referrals", () => {
  it("creates a referral and returns 201", async () => {
    createReferralMock.mockResolvedValue(referralRow());
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({
        memberId: MEMBER_ID,
        referredEmail: "friend@example.com",
        referredName: "Friendly Friend",
      }),
    });
    expect(res.status).toBe(201);
    expect(createReferralMock).toHaveBeenCalledWith(ORG_ID, {
      referrerId: MEMBER_ID,
      referredEmail: "friend@example.com",
      referredName: "Friendly Friend",
    });
    await expect(res.json()).resolves.toMatchObject({ referrerId: MEMBER_ID, status: "pending", orgId: ORG_ID });
  });

  it("returns 404 when the referrer is not a member of the org (cross-tenant guard)", async () => {
    createReferralMock.mockResolvedValue(null);
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, referredEmail: "friend@example.com" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns 400 for a missing email (zod validation)", async () => {
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(400);
    expect(createReferralMock).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid email", async () => {
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, referredEmail: "not-an-email" }),
    });
    expect(res.status).toBe(400);
    expect(createReferralMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, referredEmail: "friend@example.com" }),
    });
    expect(res.status).toBe(403);
    expect(createReferralMock).not.toHaveBeenCalled();
  });

  it("returns 401 with no Authorization header", async () => {
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID, referredEmail: "friend@example.com" }),
    });
    expect(res.status).toBe(401);
    expect(createReferralMock).not.toHaveBeenCalled();
  });
});

describe("GET /referrals", () => {
  it("returns the org's referrals", async () => {
    listReferralsMock.mockResolvedValue([referralRow()]);
    const res = await referralsRouter.request("/referrals", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listReferralsMock).toHaveBeenCalledWith(ORG_ID, { referrerId: undefined });
    await expect(res.json()).resolves.toEqual([referralRow()]);
  });

  it("returns 403 when the key lacks members:read (admin-gate)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await referralsRouter.request("/referrals", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listReferralsMock).not.toHaveBeenCalled();
  });

  it("returns 401 with no Authorization header", async () => {
    const res = await referralsRouter.request("/referrals");
    expect(res.status).toBe(401);
  });
});

describe("GET /referrals/:id", () => {
  it("returns a single referral", async () => {
    getReferralByIdMock.mockResolvedValue(referralRow());
    const res = await referralsRouter.request(`/referrals/${REFERRAL_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getReferralByIdMock).toHaveBeenCalledWith(REFERRAL_ID, ORG_ID);
    await expect(res.json()).resolves.toEqual(referralRow());
  });

  it("returns 404 when the referral is not in the org (org-scoping)", async () => {
    getReferralByIdMock.mockResolvedValue(undefined);
    const res = await referralsRouter.request(`/referrals/${REFERRAL_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks members:read (admin-gate)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await referralsRouter.request(`/referrals/${REFERRAL_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getReferralByIdMock).not.toHaveBeenCalled();
  });
});

describe("member scoping (PLA-1195)", () => {
  it.each([
    ["POST", "/members/referrals", JSON.stringify({ memberId: MEMBER_ID, referredEmail: "f@example.com" })],
    ["GET", "/referrals", undefined],
    ["GET", `/referrals/${REFERRAL_ID}`, undefined],
  ])("%s %s returns 401 with an org key but no member token", async (method, path, body) => {
    const res = await referralsRouter.request(path, {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(401);
    expect(createReferralMock).not.toHaveBeenCalled();
    expect(listReferralsMock).not.toHaveBeenCalled();
    expect(getReferralByIdMock).not.toHaveBeenCalled();
  });

  it("returns 403 when a non-admin member refers as someone else", async () => {
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID, referredEmail: "f@example.com" }),
    });
    expect(res.status).toBe(403);
    expect(createReferralMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member's list to referrals they made; an admin sees the whole camp", async () => {
    listReferralsMock.mockResolvedValue([]);
    await referralsRouter.request("/referrals", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listReferralsMock).toHaveBeenLastCalledWith(ORG_ID, { referrerId: SELF_PROFILE_ID });

    asAdmin();
    await referralsRouter.request("/referrals", { headers: AUTH_HEADER });
    expect(listReferralsMock).toHaveBeenLastCalledWith(ORG_ID, { referrerId: undefined });
  });

  it("returns 404 when a non-admin member fetches a referral someone else made", async () => {
    getReferralByIdMock.mockResolvedValue(referralRow({ referrerId: OTHER_PROFILE_ID }));
    const res = await referralsRouter.request(`/referrals/${REFERRAL_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
  });
});

describe("omitted memberId on POST /members/referrals (PLA-1195)", () => {
  it("refers as the acting member when memberId is omitted", async () => {
    createReferralMock.mockResolvedValueOnce(referralRow({ referrerId: SELF_PROFILE_ID }));
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ referredEmail: "f@example.com" }),
    });
    expect(res.status).toBe(201);
    expect(createReferralMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ referrerId: SELF_PROFILE_ID }));
  });

  it("returns 400 when an admin omits memberId", async () => {
    const res = await referralsRouter.request("/members/referrals", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ referredEmail: "f@example.com" }),
    });
    expect(res.status).toBe(400);
    expect(createReferralMock).not.toHaveBeenCalled();
  });
});
