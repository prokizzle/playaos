import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ key: vi.fn(), page: vi.fn(), operate: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/accounts-admin", () => ({
  getAdminAccounts: m.page,
  operateAdminAccounts: m.operate,
}));
const { accountsAdminRouter } = await import("../accounts-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
accountsAdminRouter.onError(errorHandler);
const ID = "33333333-3333-4333-8333-333333333333";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({ orgId: "org", keyId: "key", scopes: ["members:read", "members:write"], plan: "free" });
  m.page.mockResolvedValue({ duplicates: [], needsAttention: [], orphans: [] });
  m.operate.mockResolvedValue({ success: true });
});
it("reads only the verified admin's camp", async () => {
  expect((await accountsAdminRouter.request("/admin/accounts", { headers })).status).toBe(200);
  expect(m.page).toHaveBeenCalledWith("org");
});
it("rejects ordinary members without querying sensitive accounts", async () => {
  asMember();
  expect((await accountsAdminRouter.request("/admin/accounts", { headers })).status).toBe(403);
  expect(m.page).not.toHaveBeenCalled();
});
it("binds actor to verified admin rather than a request body identity", async () => {
  const operation = { action: "delete", profileIds: [ID] };
  expect(
    (await accountsAdminRouter.request("/admin/accounts", { method: "POST", headers, body: JSON.stringify(operation) }))
      .status,
  ).toBe(200);
  expect(m.operate).toHaveBeenCalledWith("org", SELF_PROFILE_ID, operation);
});
it("rejects malformed IDs and asserted actor overrides", async () => {
  const response = await accountsAdminRouter.request("/admin/accounts", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "merge", primaryId: ID, duplicateId: ID, actorId: ID }),
  });
  expect(response.status).toBe(400);
  expect(m.operate).not.toHaveBeenCalled();
});
