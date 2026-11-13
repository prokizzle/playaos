import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ key: vi.fn(), options: vi.fn(), resolveScope: vi.fn(), activeYear: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/directory-options", () => ({ getMemberDirectoryOptions: m.options }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
const { memberDirectoryOptionsRouter: router } = await import("../member-directory-options");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID, getMemberProfileForSupabaseUserMock } = await import(
  "./member-token-helpers"
);
router.onError(errorHandler);
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  m.options.mockReset();
  m.activeYear.mockReset().mockResolvedValue({ year: 2030 });
  m.resolveScope.mockReset().mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  asMember();
  m.key.mockResolvedValue({ orgId: "org", scopes: ["members:read"], keyId: "key", plan: "free" });
  m.options.mockResolvedValue({
    year: 2030,
    myShelterId: null,
    shiftTypes: [{ id: "type", name: "Build", secret: "private" }],
  });
});
it("rejects a camp API key alone", async () => {
  expect(
    (await router.request("/members/me/directory-options", { headers: { Authorization: headers.Authorization } }))
      .status,
  ).toBe(401);
  expect(m.options).not.toHaveBeenCalled();
});
it.each(["member", "admin"] as const)("pins %s to self and strips nonpublic fields", async (role) => {
  asMember(role);
  const result = await router.request("/members/me/directory-options?profileId=other&orgId=other", { headers });
  expect(result.status).toBe(200);
  // The configured camp year with no scope param, never the clock (playa-0i3qp.11.4.9).
  expect(m.options).toHaveBeenCalledWith(
    { orgId: "org", profileId: SELF_PROFILE_ID },
    { year: 2030 },
    { hideDraftEvents: role === "member" },
  );
  expect(await result.json()).toEqual({
    year: 2030,
    eventId: null,
    myShelterId: null,
    shiftTypes: [{ id: "type", name: "Build" }],
  });
});
it("rejects an account without a profile in the API key camp", async () => {
  getMemberProfileForSupabaseUserMock.mockResolvedValue(null);
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(403);
  expect(getMemberProfileForSupabaseUserMock).toHaveBeenCalledWith(expect.any(String), "org");
  expect(m.options).not.toHaveBeenCalled();
});
it("requires members read scope", async () => {
  m.key.mockResolvedValue({ orgId: "org", scopes: ["shifts:read"], keyId: "key", plan: "free" });
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(403);
  expect(m.options).not.toHaveBeenCalled();
});
it("answers 409 when no camp year is configured, without guessing a year (playa-0i3qp.11.4.9)", async () => {
  m.activeYear.mockResolvedValue(null);
  const result = await router.request("/members/me/directory-options", { headers });
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ error: "No active camp year configured" });
  expect(m.options).not.toHaveBeenCalled();
});
it("does not turn domain failures into empty successful choices", async () => {
  m.options.mockRejectedValue(new Error("database unavailable"));
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(500);
});

const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FOREIGN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const eventA = {
  id: EVENT_A,
  name: "Burn A",
  slug: "burn-a",
  startDate: "2030-08-25",
  endDate: "2030-09-02",
  status: "published",
};
const get = (query: string) => router.request(`/members/me/directory-options?${query}`, { headers });

describe("event scope (ADR-132, playa-0i3qp.11.3.6)", () => {
  it("reads an explicit event's shelters and shift types and reports it", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    const result = await get(`eventId=${EVENT_A}`);
    expect(result.status).toBe(200);
    expect(m.options).toHaveBeenCalledWith(
      { orgId: "org", profileId: SELF_PROFILE_ID },
      { year: 2030, eventId: EVENT_A },
      { hideDraftEvents: true },
    );
    expect((await result.json()).eventId).toBe(EVENT_A);
  });

  it("resolves an unambiguous year to its one event", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    expect((await get("year=2030")).status).toBe(200);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: "org", year: 2030, eventId: undefined });
    expect(m.options).toHaveBeenCalledWith(expect.anything(), { year: 2030, eventId: EVENT_A }, expect.anything());
  });

  it("is 409 EVENT_REQUIRED for a year with two events", async () => {
    m.resolveScope.mockResolvedValue({
      status: "event_required",
      year: 2030,
      candidates: [eventA, { ...eventA, id: FOREIGN, slug: "burn-b" }],
    });
    const result = await get("year=2030");
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(m.options).not.toHaveBeenCalled();
  });

  it("is 404 for another org's event", async () => {
    m.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: FOREIGN });
    expect((await get(`eventId=${FOREIGN}`)).status).toBe(404);
    expect(m.options).not.toHaveBeenCalled();
  });

  it("is 404 for a member when the year disagrees with eventId, so a 400 cannot confirm a hidden event", async () => {
    m.resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2029 });
    expect((await get(`eventId=${EVENT_A}&year=2029`)).status).toBe(404);
  });

  it("is 400 for a malformed eventId", async () => {
    expect((await get("eventId=nope")).status).toBe(400);
    expect(m.options).not.toHaveBeenCalled();
  });
});

describe("draft events stay admin-only (playa-0i3qp.11.127)", () => {
  const draft = { ...eventA, status: "draft" };
  it("answers a member's draft event like an unknown id", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: draft });
    expect((await get(`eventId=${EVENT_A}`)).status).toBe(404);
    expect(m.options).not.toHaveBeenCalled();
  });
  it("still reads a draft event for an active admin", async () => {
    asMember("admin");
    m.resolveScope.mockResolvedValue({ status: "event", event: draft });
    expect((await get(`eventId=${EVENT_A}`)).status).toBe(200);
    expect(m.options).toHaveBeenCalledWith(
      expect.anything(),
      { year: 2030, eventId: EVENT_A },
      { hideDraftEvents: false },
    );
  });
  // A year whose only event is a draft resolves to the annual scope for a member; the draft's
  // shelter keeps its year, so the reader must be told to leave it out (#2517 review round 2).
  it("tells the annual reader to leave a member's draft-event shelters out, and an admin's in", async () => {
    expect((await get("year=2030")).status).toBe(200);
    expect(m.options).toHaveBeenLastCalledWith(expect.anything(), { year: 2030 }, { hideDraftEvents: true });
    asMember("admin");
    expect((await get("year=2030")).status).toBe(200);
    expect(m.options).toHaveBeenLastCalledWith(expect.anything(), { year: 2030 }, { hideDraftEvents: false });
  });
});
