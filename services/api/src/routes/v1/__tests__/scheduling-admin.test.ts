import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ key: vi.fn(), read: vi.fn(), write: vi.fn(), feed: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/scheduling/admin-settings", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/scheduling/admin-settings")),
  getSchedulingSettings: m.read,
  runSchedulingOperation: m.write,
}));
vi.mock("@playa-os/portal-data/scheduling/calendar-feed", () => ({ getInterviewCalendarFeed: m.feed }));
const { schedulingAdminRouter } = await import("../scheduling-admin");
const { schedulingFeedRouter } = await import("../scheduling-feed");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
schedulingAdminRouter.onError(errorHandler);
schedulingFeedRouter.onError(errorHandler);
const key = { Authorization: "Bearer pk_live_test" };
const headers = { ...key, ...MEMBER_HEADER, "Content-Type": "application/json" };
const TOKEN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key",
    scopes: ["applications:read", "applications:write"],
    plan: "free",
  });
  m.write.mockResolvedValue({ token: TOKEN });
});
it.each([asMember, asInactiveAdmin])("rejects nonadmin/inactive scheduling writes", async (actor) => {
  actor();
  expect(
    (
      await schedulingAdminRouter.request("/admin/scheduling/settings", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "rotate_feed" }),
      })
    ).status,
  ).toBe(403);
  expect(m.write).not.toHaveBeenCalled();
});
it("binds token rotation to verified profile", async () => {
  expect(
    (
      await schedulingAdminRouter.request("/admin/scheduling/settings", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "rotate_feed" }),
      })
    ).status,
  ).toBe(200);
  expect(m.write).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, { action: "rotate_feed" });
});
it("does not permit profile override", async () => {
  expect(
    (
      await schedulingAdminRouter.request("/admin/scheduling/settings", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "rotate_feed", profileId: TOKEN }),
      })
    ).status,
  ).toBe(400);
  expect(m.write).not.toHaveBeenCalled();
});
it("rejects invalid subscription without member session fallback", async () => {
  m.feed.mockResolvedValue(null);
  expect((await schedulingFeedRouter.request(`/scheduling/feed/all?token=${TOKEN}`, { headers: key })).status).toBe(
    401,
  );
  expect(m.feed).toHaveBeenCalledWith("org-a", TOKEN, "all");
});
it("allows valid opaque subscription without member JWT and disables caching", async () => {
  m.feed.mockResolvedValue([]);
  const response = await schedulingFeedRouter.request(`/scheduling/feed/all?token=${TOKEN}`, { headers: key });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual([]);
});

it("reads active booking links with the verified camp and profile", async () => {
  m.read.mockResolvedValue({
    googleConnected: false,
    interviewer: null,
    availability: [],
    overrides: [],
    bookings: [],
    bookingLinks: [{ id: TOKEN, title: "Interview" }],
  });
  const response = await schedulingAdminRouter.request("/admin/scheduling/settings", { headers });
  expect(response.status).toBe(200);
  expect((await response.json()).bookingLinks).toEqual([{ id: TOKEN, title: "Interview" }]);
  expect(m.read).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID);
});
it.each([asMember, asInactiveAdmin])("rejects member/inactive access to booking configuration", async (actor) => {
  actor();
  const response = await schedulingAdminRouter.request("/admin/scheduling/settings", { headers });
  expect(response.status).toBe(403);
  expect(m.read).not.toHaveBeenCalled();
});
