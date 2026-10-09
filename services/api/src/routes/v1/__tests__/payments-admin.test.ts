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

const financeMock = vi.fn();
vi.mock("@playa-os/portal-data/payments/admin", () => ({
  applyAdminPaymentOperation: updateMock,
  requireFinanceProfile: financeMock,
  getUnmatchedRefunds: vi.fn(),
  getMemberPayments: vi.fn(),
  getAdminPaymentSummary: vi.fn(),
  exportMonarchPayments: vi.fn(),
}));
const { paymentsAdminRouter: router } = await import("../payments-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
router.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const body = { action: "manual_payment", payerId: SELF_PROFILE_ID, amount: 100, method: "cash" };
const request = (data: unknown = body, h: Record<string, string> = headers) =>
  router.request("/admin/payments/operations", { method: "POST", headers: h, body: JSON.stringify(data) });
beforeEach(() => {
  vi.clearAllMocks();
  financeMock.mockReset();
  updateMock.mockReset();
  asMember();
  financeMock.mockResolvedValue(undefined);
  updateMock.mockResolvedValue({ success: true });
  validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:write"], plan: "free" });
});
describe("finance operations", () => {
  it("permits a finance-capable member using their acting identity", async () => {
    expect((await request()).status).toBe(200);
    expect(financeMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID);
    expect(updateMock).toHaveBeenCalledWith(orgId, SELF_PROFILE_ID, body);
  });
  it("denies callers without finance capability", async () => {
    financeMock.mockRejectedValue(new ForbiddenError("Finance role required"));
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects missing session", async () => {
    expect(
      (await request(body, { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" })).status,
    ).toBe(401);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("rejects nonpositive money before writes", async () => {
    expect((await request({ ...body, amount: -1 })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId, keyId: "key", scopes: ["members:read"], plan: "free" });
    expect((await request()).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
});
