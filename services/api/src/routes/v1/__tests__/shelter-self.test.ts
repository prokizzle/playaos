import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ key: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), page: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/shelters/owner", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/shelters/owner")>(
    "@playa-os/portal-data/shelters/owner",
  )),
  createOwnedShelter: mocks.create,
  updateOwnedShelter: mocks.update,
  deleteOwnedShelter: mocks.remove,
}));
vi.mock("@playa-os/portal-data/shelters/member-page", () => ({ getMemberShelterPage: mocks.page }));
const { shelterSelfRouter } = await import("../shelter-self");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID, SELF_SUB } = await import("./member-token-helpers");
shelterSelfRouter.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const shelterId = "22222222-2222-4222-8222-222222222222";
const key = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" };
const member = { ...key, ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  asMember();
  mocks.key.mockResolvedValue({ orgId, scopes: ["members:read", "members:write"], keyId: "key-1", plan: "free" });
  mocks.create.mockResolvedValue({ shelterId, shareUrl: null });
  mocks.page.mockResolvedValue({ currentAssignment: null, availableShelters: [], pendingInvites: [] });
  mocks.remove.mockResolvedValue({ shelterType: "tent" });
});
describe("self shelter API", () => {
  it("binds shelter owner and marketplace identity to the member token", async () => {
    const body = { shelterType: "tent", name: "Tent", maxOccupants: 2, completeWizard: true };
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, supabaseUserId: SELF_SUB }, body);
  });
  it("rejects client supplied ownership", async () => {
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify({ shelterType: "tent", maxOccupants: 2, ownerUserId: "other" }),
    });
    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("requires member JWT for reads and writes", async () => {
    expect((await shelterSelfRouter.request("/members/me/shelters", { headers: key })).status).toBe(401);
    expect(
      (await shelterSelfRouter.request(`/members/me/shelters/${shelterId}`, { method: "DELETE", headers: key })).status,
    ).toBe(401);
    expect(mocks.page).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("passes explicit camp year with server-resolved self identity", async () => {
    const response = await shelterSelfRouter.request("/members/me/shelters?year=2027&userId=other", {
      headers: member,
    });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, year: 2027 });
  });
  it("forbids mutations with read-only key scope", async () => {
    mocks.key.mockResolvedValue({ orgId, scopes: ["members:read"], keyId: "key-1", plan: "free" });
    expect(
      (await shelterSelfRouter.request(`/members/me/shelters/${shelterId}`, { method: "DELETE", headers: member }))
        .status,
    ).toBe(403);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
