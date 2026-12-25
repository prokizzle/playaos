import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
  feed: vi.fn(),
  resolveEventScope: vi.fn(),
  activeYear: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: m.resolveEventScope,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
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
  });
  m.write.mockResolvedValue({ token: TOKEN });
  m.activeYear.mockResolvedValue({ year: 2026 });
  m.resolveEventScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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
  expect(m.feed).toHaveBeenCalledWith("org-a", TOKEN, "all", expect.any(Function));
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

describe("calendar feed with an event scope (ADR-132)", () => {
  const EVENT = "66666666-6666-4666-8666-666666666666";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2027-03-01", endDate: null };
  // The feed checks its token first, then asks the route for the scope; capture what the route resolves.
  const resolvedScopes: unknown[] = [];
  beforeEach(() => {
    resolvedScopes.length = 0;
    m.feed.mockImplementation(async (_org: string, _token: string, _who: string, resolve: () => Promise<unknown>) => {
      resolvedScopes.push(await resolve());
      return [];
    });
  });
  const feed = (query = "") =>
    schedulingFeedRouter.request(`/scheduling/feed/all?token=${TOKEN}${query}`, { headers: key });

  it("scopes an explicit event's feed to that event", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    expect((await feed(`&eventId=${EVENT}`)).status).toBe(200);
    expect(resolvedScopes).toEqual([{ year: 2027, eventId: EVENT }]);
  });

  it("keeps an unambiguous year-only feed on the annual path", async () => {
    expect((await feed("&year=2025")).status).toBe(200);
    expect(resolvedScopes).toEqual([{ year: 2025 }]);
  });

  it("resolves an unscoped feed through the active camp year", async () => {
    expect((await feed()).status).toBe(200);
    expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-a", year: 2026, eventId: undefined });
    expect(resolvedScopes).toEqual([{ year: 2026 }]);
  });

  it("answers 409 for an unscoped feed when no camp year is configured", async () => {
    m.activeYear.mockResolvedValue(null);
    expect((await feed()).status).toBe(409);
  });

  it("returns 409 EVENT_REQUIRED when the year matches several events", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event_required", year: 2027, candidates: [event] });
    const response = await feed("&year=2027");
    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
  });

  it("returns 404 for an event outside the organization", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT });
    expect((await feed(`&eventId=${EVENT}`)).status).toBe(404);
  });

  it("rejects a malformed eventId before reading the feed", async () => {
    expect((await feed("&eventId=nope")).status).toBe(400);
    expect(m.feed).not.toHaveBeenCalled();
  });
});
