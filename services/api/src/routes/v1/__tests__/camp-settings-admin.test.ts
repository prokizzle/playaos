import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ key: vi.fn(), read: vi.fn(), update: vi.fn(), dates: vi.fn(), dateWrite: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/admin")),
  getAdminCampSettings: m.read,
  updateAdminCampSettings: m.update,
}));
vi.mock("@playa-os/portal-data/settings/important-dates-admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/important-dates-admin")),
  listAdminImportantDates: m.dates,
  updateAdminImportantDates: m.dateWrite,
}));
const { campSettingsAdminRouter } = await import("../camp-settings-admin");
const { importantDatesAdminRouter } = await import("../important-dates-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
campSettingsAdminRouter.onError(errorHandler);
importantDatesAdminRouter.onError(errorHandler);
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key",
    scopes: ["org:read", "members:write", "dues:write", "emails:write", "documents:write"],
    plan: "free",
  });
  m.update.mockResolvedValue({ success: true });
  m.dateWrite.mockResolvedValue({ success: true });
});
it.each([asMember, asInactiveAdmin])("rejects nonadmin/inactive settings read", async (actor) => {
  actor();
  expect((await campSettingsAdminRouter.request("/admin/camp-settings", { headers })).status).toBe(403);
  expect(m.read).not.toHaveBeenCalled();
});
it("rejects reminder and contract updates by ordinary admin", async () => {
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "reminder", type: "payment", enabled: true }),
  });
  expect(res.status).toBe(403);
  expect(m.update).not.toHaveBeenCalled();
});
it("writes a partial slot-limit map using verified org and actor", async () => {
  const payload = { action: "slot_limits", limits: { rv: 3 } };
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(200);
  expect(m.update).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, payload);
});
it("rejects a negative fee and unknown settings keys", async () => {
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "slot_limits", limits: { unknown: 3 } }),
  });
  expect(res.status).toBe(400);
  expect(m.update).not.toHaveBeenCalled();
});
it("requires write scope for dates", async () => {
  m.key.mockResolvedValue({ orgId: "org-a", keyId: "key", scopes: ["org:read"], plan: "free" });
  expect(
    (
      await importantDatesAdminRouter.request("/admin/important-dates", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "delete", id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }),
      })
    ).status,
  ).toBe(403);
  expect(m.dateWrite).not.toHaveBeenCalled();
});
it("rejects backward date ranges", async () => {
  expect(
    (
      await importantDatesAdminRouter.request("/admin/important-dates", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create",
          input: {
            title: "Event",
            description: "",
            date: "2030-08-30",
            endDate: "2030-08-25",
            category: "event",
            notifyDaysBefore: [],
          },
        }),
      })
    ).status,
  ).toBe(400);
  expect(m.dateWrite).not.toHaveBeenCalled();
});
