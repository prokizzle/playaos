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

vi.mock("@playa-os/portal-data/shelters/payer-requests", () => ({
  requestPayerShelter: updateMock,
  listPendingPayerRequests: listMock,
  resolvePayerRequests: resolveMock,
}));
const { shelterPayerRequestsRouter: onboardingRouter } = await import("../shelter-payer-requests");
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

describe("payer request endpoints", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("creates from authenticated member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { existingShelterId: null } });
    const response = await onboardingRouter.request("/shelters/payer-requests", {
      method: "POST",
      headers,
      body: JSON.stringify({ payerUserId: id, year: 2027 }),
    });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, payerUserId: id, year: 2027 });
  });
  it("lists only acting payer even for admin", async () => {
    listMock.mockResolvedValue([]);
    expect((await onboardingRouter.request("/shelters/payer-requests?year=2027", { headers })).status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({ orgId: ORG, userId: SELF_PROFILE_ID, year: 2027 });
  });
  it("rejects requester identity in payload", async () => {
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests", {
          method: "POST",
          headers,
          body: JSON.stringify({ payerUserId: id, userId: id }),
        })
      ).status,
    ).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires member token for payer reads", async () => {
    expect((await onboardingRouter.request("/shelters/payer-requests", { headers: ORG_KEY_ONLY })).status).toBe(401);
  });
  it("requires member write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests", {
          method: "POST",
          headers,
          body: JSON.stringify({ payerUserId: id }),
        })
      ).status,
    ).toBe(403);
  });
  it("maps capacity failure on resolution", async () => {
    resolveMock.mockResolvedValue({ ok: false, code: "conflict", error: "Shelter is at capacity" });
    expect(
      (
        await onboardingRouter.request("/shelters/payer-requests/resolve", {
          method: "POST",
          headers,
          body: JSON.stringify({ shelterId: id, decisions: [{ assignmentId: id, approved: true }] }),
        })
      ).status,
    ).toBe(409);
  });
});
