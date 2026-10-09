import { beforeEach, expect, it, vi } from "vitest";

const validate = vi.fn();
const run = vi.fn();
const imported = vi.fn();
const history = vi.fn();
const exported = vi.fn();
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/admin-operations", async () => {
  const { AdminMemberError } = await import("@playa-os/portal-data/members/admin-member-permissions");
  return {
    AdminMemberError,
    runAdminMemberOperation: run,
    getAdminMemberHistory: history,
    getAdminMemberDetail: vi.fn(),
  };
});
vi.mock("@playa-os/portal-data/members/admin-export", () => ({ getAdminMemberExport: exported }));
vi.mock("@playa-os/portal-data/members/admin-import", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/members/admin-import")>(
    "@playa-os/portal-data/members/admin-import",
  )),
  runAdminImportOperation: imported,
}));
const { membersAdminOperationsRouter: router } = await import("../members-admin-operations");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");
router.onError(errorHandler);
const ORG = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validate.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["members:read", "members:write"], plan: "free" });
  run.mockResolvedValue({ success: true });
  history.mockResolvedValue([]);
  exported.mockResolvedValue([]);
});
it("rejects org key alone and ordinary members before mutations", async () => {
  for (const auth of [{ Authorization: "Bearer pk_live_test" }, headers]) {
    asMember();
    const res = await router.request("/members/admin/operation", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", profileId: OTHER_PROFILE_ID }),
    });
    expect([401, 403]).toContain(res.status);
  }
  expect(run).not.toHaveBeenCalled();
});
it("passes only authenticated tenant and actor to the operation", async () => {
  const payload = { action: "role", profileId: OTHER_PROFILE_ID, role: "member" };
  const res = await router.request("/members/admin/operation", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(200);
  expect(run).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID }, payload);
});
it("rejects injected tenant and arbitrary profile fields", async () => {
  const res = await router.request("/members/admin/operation", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "profile", profileId: OTHER_PROFILE_ID, profile: { role: "admin" }, orgId: ORG }),
  });
  expect(res.status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});
it("requires read scope and admin for export and history", async () => {
  asMember();
  expect((await router.request("/members/admin/export?year=2027", { headers })).status).toBe(403);
  expect(exported).not.toHaveBeenCalled();
  asAdmin();
  expect((await router.request(`/members/admin/${OTHER_PROFILE_ID}/history`, { headers })).status).toBe(200);
  expect(history).toHaveBeenCalledWith(ORG, OTHER_PROFILE_ID);
  expect((await router.request("/members/admin/export?year=2027", { headers })).status).toBe(200);
  expect(exported).toHaveBeenCalledWith(ORG, 2027);
});
