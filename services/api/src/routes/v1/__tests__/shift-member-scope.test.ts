import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  activeYear: vi.fn(),
  resolveScope: vi.fn(),
  view: vi.fn(),
  mobile: vi.fn(),
  action: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: m.validateApiKey,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/shifts/member-view", () => ({ getMemberShiftView: m.view }));
vi.mock("@playa-os/portal-data/shifts/member-mobile", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/shifts/member-mobile")>()),
  getMobileShifts: m.mobile,
  runMemberShiftAction: m.action,
}));
const { ShiftEventReadOnlyError, ShiftNotParticipantError, ShiftSchedulingDisabledError } = await import(
  "@playa-os/portal-data/shifts/member-mobile"
);
const { shiftMemberViewRouter } = await import("../shift-member-view");
const { shiftMemberMobileRouter } = await import("../shift-member-mobile");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
shiftMemberViewRouter.onError(errorHandler);
shiftMemberMobileRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_A = "22222222-2222-4222-8222-222222222222";
const EVENT_B = "33333333-3333-4333-8333-333333333333";
const SHIFT_ID = "44444444-4444-4444-8444-444444444444";
const eventA = {
  id: EVENT_A,
  name: "Burn 2027",
  slug: "burn-2027",
  startDate: "2027-08-29",
  endDate: null,
  status: "published",
};
const eventB = { ...eventA, id: EVENT_B, name: "Spring 2027", slug: "spring-2027", startDate: "2027-04-10" };
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };

const routes = [
  {
    name: "GET /members/shifts/view",
    router: shiftMemberViewRouter,
    url: (query = "") => `/members/shifts/view${query ? `?${query}` : ""}`,
    read: m.view,
    scopeOf: () => m.view.mock.calls[0][2],
  },
  {
    name: "GET /members/shifts/mobile",
    router: shiftMemberMobileRouter,
    url: (query = "") => `/members/shifts/mobile?date=2027-08-20${query ? `&${query}` : ""}`,
    read: m.mobile,
    scopeOf: () => m.mobile.mock.calls[0][4],
  },
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  asMember();
  m.validateApiKey.mockResolvedValue({
    orgId: ORG_ID,
    scopes: ["shifts:read", "shifts:write"],
    keyId: "key-1",
    plan: "free",
  });
  m.activeYear.mockReset();
  m.activeYear.mockResolvedValue({ year: 2027 });
  m.resolveScope.mockReset();
  m.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  m.view.mockReset();
  m.view.mockImplementation(async (_org: string, _profile: string, scope: { year: number; eventId?: string }) => ({
    year: scope.year,
    eventId: scope.eventId ?? null,
    arrivalDate: null,
    departureDate: null,
    shifts: [],
  }));
  m.mobile.mockReset();
  m.mobile.mockResolvedValue({ shifts: [], profile: { arrivalDate: null, departureDate: null, status: "active" } });
  m.action.mockReset();
});

describe.each(routes)("$name event scope", ({ router, url, read, scopeOf }) => {
  it("reads an explicit event without consulting the active year", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    const response = await router.request(url(`eventId=${EVENT_A}`), { headers });
    expect(response.status).toBe(200);
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(scopeOf()).toEqual({ year: 2027, eventId: EVENT_A });
    expect(await response.json()).toMatchObject({ year: 2027, eventId: EVENT_A });
  });

  it("resolves an unambiguous year to its event", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    const response = await router.request(url("year=2027"), { headers });
    expect(response.status).toBe(200);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2027, eventId: undefined });
    expect(scopeOf()).toEqual({ year: 2027, eventId: EVENT_A });
  });

  it("reads a year with no event on the annual path", async () => {
    const response = await router.request(url("year=2026"), { headers });
    expect(response.status).toBe(200);
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(scopeOf()).toEqual({ year: 2026 });
    expect(await response.json()).toMatchObject({ year: 2026, eventId: null });
  });

  it("uses the configured active camp year when no scope is sent, never the clock", async () => {
    m.activeYear.mockResolvedValue({ year: 2031 });
    const response = await router.request(url(), { headers });
    expect(response.status).toBe(200);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2031, eventId: undefined });
    expect(scopeOf()).toEqual({ year: 2031 });
  });

  it("returns 400 without reading when no scope is sent and no camp year is configured", async () => {
    m.activeYear.mockResolvedValue(null);
    const response = await router.request(url(), { headers });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(read).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED with candidates and no read when the year matches several events", async () => {
    m.resolveScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [eventA, eventB] });
    const response = await router.request(url("year=2027"), { headers });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT_A, EVENT_B]);
    expect(read).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    m.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_B });
    const response = await router.request(url(`eventId=${EVENT_B}`), { headers });
    expect(response.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("returns 404 when year and eventId disagree, so a hidden event is not confirmed", async () => {
    m.resolveScope.mockResolvedValue({ status: "year_mismatch", year: 2026, eventId: EVENT_A });
    const response = await router.request(url(`year=2026&eventId=${EVENT_A}`), { headers });
    expect(response.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("answers a draft event as 404 and reads nothing (ADR-128)", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, status: "draft" } });
    const response = await router.request(url(`eventId=${EVENT_A}`), { headers });
    expect(response.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("reads an archived event (read-only, ADR-128)", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, status: "archived" } });
    const response = await router.request(url(`eventId=${EVENT_A}`), { headers });
    expect(response.status).toBe(200);
    expect(scopeOf()).toEqual({ year: 2027, eventId: EVENT_A });
  });

  it("lists only published candidates in a 409 EVENT_REQUIRED", async () => {
    m.resolveScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [eventA, { ...eventB, status: "draft" }],
    });
    const response = await router.request(url("year=2027"), { headers });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT_A]);
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["eventId=not-a-uuid", "year=1999"])("rejects %s with the 400 envelope before resolving", async (query) => {
    const response = await router.request(url(query), { headers });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(m.resolveScope).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("needs a year for an undated event, then reads it", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: null } });
    expect((await router.request(url(`eventId=${EVENT_A}`), { headers })).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    const response = await router.request(url(`eventId=${EVENT_A}&year=2027`), { headers });
    expect(response.status).toBe(200);
    expect(scopeOf()).toEqual({ year: 2027, eventId: EVENT_A });
  });

  it("passes each same-year event its own scope", async () => {
    m.resolveScope.mockResolvedValueOnce({ status: "event", event: eventA });
    m.resolveScope.mockResolvedValueOnce({ status: "event", event: eventB });
    await router.request(url(`eventId=${EVENT_A}`), { headers });
    await router.request(url(`eventId=${EVENT_B}`), { headers });
    const scopes = read.mock.calls.map((call) => call.at(-1));
    expect(scopes).toEqual([
      { year: 2027, eventId: EVENT_A },
      { year: 2027, eventId: EVENT_B },
    ]);
  });

  it("requires the shifts read scope before resolving", async () => {
    m.validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: [], keyId: "key-1", plan: "free" });
    const response = await router.request(url(`eventId=${EVENT_A}`), { headers });
    expect(response.status).toBe(403);
    expect(m.resolveScope).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});

describe("member identity", () => {
  it("reads the view for the verified member only", async () => {
    await shiftMemberViewRouter.request(`/members/shifts/view?memberId=${SHIFT_ID}`, { headers });
    expect(m.view).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, { year: 2027 });
  });

  it("reads mobile shifts for the verified member with the requested type and date", async () => {
    await shiftMemberMobileRouter.request("/members/shifts/mobile?type=my-shifts&date=2027-08-20", { headers });
    expect(m.mobile).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, "my-shifts", "2027-08-20", { year: 2027 });
  });
});

describe("POST /members/shifts/actions", () => {
  const signup = () =>
    shiftMemberMobileRouter.request("/members/shifts/actions", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "signup", shiftId: SHIFT_ID }),
    });

  it("returns 403 NOT_PARTICIPANT, not 500, for a non-participant on an event shift", async () => {
    m.action.mockRejectedValue(new ShiftNotParticipantError());
    const response = await signup();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_PARTICIPANT" });
  });

  it("returns 403 FORBIDDEN when the event's shift scheduling is off (playa-0i3qp.11.70)", async () => {
    // Arrange
    m.action.mockRejectedValue(new ShiftSchedulingDisabledError("Shift scheduling is disabled for this event"));

    // Act
    const response = await signup();

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: "Shift scheduling is disabled for this event",
      code: "FORBIDDEN",
    });
  });

  it("returns 403 EVENT_READ_ONLY, not FORBIDDEN, for a shift on an archived event", async () => {
    // Arrange
    m.action.mockRejectedValue(new ShiftEventReadOnlyError());

    // Act
    const response = await signup();

    // Assert: the message old mobile builds show verbatim is unchanged.
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "This event is archived and its shifts are read-only",
      code: "EVENT_READ_ONLY",
    });
  });

  it("keeps the signup unscoped", async () => {
    m.action.mockResolvedValue({ success: true });
    expect((await signup()).status).toBe(200);
    expect(m.action).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, { action: "signup", shiftId: SHIFT_ID });
    expect(m.resolveScope).not.toHaveBeenCalled();
  });
});
