import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const listMock = vi.fn();
const resolveMock = vi.fn();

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

vi.mock("@playa-os/portal-data/shelters/social", () => ({
  requestShelterJoin: updateMock,
  listShelterInviteCandidates: listMock,
  searchShelterMembers: listMock,
  previewShelterJoin: listMock,
  decideShelterJoin: resolveMock,
  ShelterSocialError: class extends Error {},
}));
const { shelterSocialRouter: onboardingRouter } = await import("../shelter-social");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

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

describe("shelter social authorization", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("pins join request to acting member", async () => {
    asMember();
    updateMock.mockResolvedValue({ id });
    expect((await onboardingRouter.request(`/shelters/${id}/request-join`, { method: "POST", headers })).status).toBe(
      200,
    );
    expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, shelterId: id });
  });
  it("requires member session for private invitation candidates", async () => {
    expect(
      (await onboardingRouter.request(`/shelters/${id}/invite-candidates`, { headers: ORG_KEY_ONLY })).status,
    ).toBe(401);
    expect(listMock).not.toHaveBeenCalled();
  });
  it("allows signed preview without member session but binds org key", async () => {
    listMock.mockResolvedValue({ shelterName: "Tent", requesterName: "Member", status: "pending" });
    expect(
      (await onboardingRouter.request("/shelters/join-requests/preview?token=signed", { headers: ORG_KEY_ONLY }))
        .status,
    ).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, token: "signed" });
  });
  it("allows signed decision with org key and validates boolean decision", async () => {
    resolveMock.mockResolvedValue({ success: true, status: "confirmed" });
    const options = {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ token: "signed", approved: true }),
    };
    expect((await onboardingRouter.request("/shelters/join-requests/decision", options)).status).toBe(200);
    expect(resolveMock).toHaveBeenCalledWith({ orgId: ORG, token: "signed", approved: true });
    expect(
      (
        await onboardingRouter.request("/shelters/join-requests/decision", {
          ...options,
          body: JSON.stringify({ token: "signed", approved: "yes" }),
        })
      ).status,
    ).toBe(400);
  });
  it("requires write scope for confirmation", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (
        await onboardingRouter.request("/shelters/join-requests/decision", {
          method: "POST",
          headers,
          body: JSON.stringify({ token: "signed", approved: true }),
        })
      ).status,
    ).toBe(403);
  });
});

it("search returns only same-camp names through acting member context", async () => {
  listMock.mockResolvedValue([{ id: "member", name: "Casey" }]);
  const response = await onboardingRouter.request("/shelters/member-search?q=Casey", {
    headers: { ...ORG_KEY_ONLY, ...asMember() },
  });
  expect(response.status).toBe(200);
  expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, q: "Casey" });
});
