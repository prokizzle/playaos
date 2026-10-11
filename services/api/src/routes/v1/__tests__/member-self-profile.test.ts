import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const readMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/members/self-profile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/members/self-profile")>();
  return {
    ...actual,
    updateMemberSelfProfile: updateMock,
    getMemberSelfProfile: readMock,
    findMemberReferrers: vi.fn().mockResolvedValue([]),
    getMemberReferrer: vi.fn().mockResolvedValue(null),
  };
});
const { memberSelfProfileRouter: router } = await import("../member-self-profile");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

router.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("member self profile", () => {
  const url = "/members/me/profile";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("pins partial profile and travel edits to the authenticated member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
    const body = {
      profile: { emergencyContactPhone: "123" },
      campYear: { arrivalDate: "2026-08-20", isStrike: false },
      year: 2026,
    };
    const response = await router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body);
  });
  it("binds attendance-history-only writes to the verified member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ yearsAttended: [2025] }) })).status,
    ).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { yearsAttended: [2025] });
  });
  it.each([
    {},
    { yearsAttended: [2099] },
    { yearsAttended: [2025, 2025] },
    { profile: { role: "admin" } },
    { profileId: SELF_PROFILE_ID, profile: { bio: "test" } },
    { profile: { orgId: ORG } },
    { campYear: { arrivalDate: "invalid" } },
    { campYear: { transportMode: "flying" } },
    { profile: { showSocialsInDirectory: "false" } },
  ])("rejects invalid or privileged fields %j", async (body) => {
    const response = await router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires a member credential", async () => {
    expect((await router.request(url, { headers: ORG_KEY_ONLY })).status).toBe(401);
    expect(readMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ profile: { bio: "test" } }) }))
        .status,
    ).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns a missing member as 404", async () => {
    readMock.mockResolvedValue(null);
    expect((await router.request(url, { headers })).status).toBe(404);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, undefined);
  });
  it("returns a missing camp year as validation failure", async () => {
    updateMock.mockResolvedValue({ ok: false, code: "validation", error: "Camp year not found" });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ campYear: { isStrike: true } }) }))
        .status,
    ).toBe(400);
  });
});
