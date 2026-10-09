import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({ applyAdminShelterOperation: updateMock }));
const { sheltersAdminOperationsRouter: router } = await import("../shelters-admin-operations");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");
router.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const shelterId = "99999999-9999-4999-8999-999999999999";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const body = { action: "placement", shelterId, mapX: 1, mapY: 2 };
const request = (payload = body, requestHeaders = headers) =>
  router.request("/admin/shelters/operations", {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(payload),
  });
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:write"], plan: "free" });
  updateMock.mockResolvedValue({ success: true });
});
describe("admin shelter operations", () => {
  it("binds operations to the API key tenant", async () => {
    expect((await request()).status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(orgId, body);
  });
  it("requires administrator session", async () => {
    asMember();
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:read"], plan: "free" });
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects malformed coordinates before dispatch", async () => {
    expect((await request({ ...body, mapX: 0.5 })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
});
