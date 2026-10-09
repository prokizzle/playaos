import { beforeEach, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();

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

vi.mock("@playa-os/portal-data/members/bikes", () => ({
  getMemberFleetStatus: updateMock,
  reserveMemberFleetBike: updateMock,
  MemberBikeError: class extends Error {},
}));
const { memberBikesRouter: onboardingRouter } = await import("../member-bikes");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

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

it("pins fleet reads to acting member and explicit year", async () => {
  updateMock.mockResolvedValue({ bikeTypes: [], rental: null, hasSignedWaiver: false, year: 2028 });
  expect(
    (await onboardingRouter.request("/members/me/bikes?year=2028", { headers: { ...ORG_KEY_ONLY, ...asMember() } }))
      .status,
  ).toBe(200);
  expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID, year: 2028 });
});
it("requires session for fleet reads", async () => {
  expect((await onboardingRouter.request("/members/me/bikes", { headers: ORG_KEY_ONLY })).status).toBe(401);
  expect(updateMock).not.toHaveBeenCalled();
});
it("rejects caller-supplied member identity on reservation", async () => {
  expect(
    (
      await onboardingRouter.request("/members/me/bikes", {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
        body: JSON.stringify({ bikeTypeId: SELF_PROFILE_ID, memberId: SELF_PROFILE_ID }),
      })
    ).status,
  ).toBe(400);
  expect(updateMock).not.toHaveBeenCalled();
});
