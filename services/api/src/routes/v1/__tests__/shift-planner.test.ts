import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  planner: vi.fn(),
  activeYear: vi.fn(),
  resolveScope: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/shifts/planner", () => ({ getShiftPlannerData: mocks.planner }));

const { shiftPlannerRouter: router } = await import("../shift-planner");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");
router.onError(errorHandler);

const ORG_ID = "org-a";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_EVENT_ID = "33333333-3333-4333-8333-333333333333";
const event = { id: EVENT_ID, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };
const get = (query = "") => router.request(`/admin/shifts/planner${query}`, { headers });

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mocks.key.mockResolvedValue({ orgId: ORG_ID, keyId: "key-a", scopes: ["shifts:read", "members:read"] });
  mocks.activeYear.mockReset();
  mocks.activeYear.mockResolvedValue({ year: 2027 });
  mocks.resolveScope.mockReset();
  mocks.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  mocks.planner.mockReset();
  mocks.planner.mockImplementation(async (_org: string, scope: { year: number; eventId?: string }) => ({
    year: scope.year,
    eventId: scope.eventId ?? null,
    shelters: [],
    members: [],
  }));
});

describe("GET /admin/shifts/planner event scope (ADR-132)", () => {
  it("reads an explicit event and returns its eventId", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event });
    const response = await get(`?eventId=${EVENT_ID}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ year: 2027, eventId: EVENT_ID });
    expect(mocks.planner).toHaveBeenCalledWith(ORG_ID, { year: 2027, eventId: EVENT_ID });
    expect(mocks.activeYear).not.toHaveBeenCalled();
  });

  it("resolves an unambiguous year to its event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event });
    expect((await get("?year=2027")).status).toBe(200);
    expect(mocks.resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2027, eventId: undefined });
    expect(mocks.planner).toHaveBeenCalledWith(ORG_ID, { year: 2027, eventId: EVENT_ID });
  });

  it("reads a year with no event on the annual path", async () => {
    const response = await get("?year=2026");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ year: 2026, eventId: null });
    expect(mocks.planner).toHaveBeenCalledWith(ORG_ID, { year: 2026 });
  });

  it("defaults to the configured active camp year, never the calendar", async () => {
    expect((await get()).status).toBe(200);
    expect(mocks.activeYear).toHaveBeenCalledWith(ORG_ID);
    expect(mocks.planner).toHaveBeenCalledWith(ORG_ID, { year: 2027 });
  });

  it("answers 400 when no camp year is configured and no scope is sent", async () => {
    mocks.activeYear.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.planner).not.toHaveBeenCalled();
  });

  it("answers 409 EVENT_REQUIRED when the year matches several events, without reading", async () => {
    mocks.resolveScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: OTHER_EVENT_ID, slug: "work-weekend-2027" }],
    });
    const response = await get("?year=2027");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
    expect(mocks.planner).not.toHaveBeenCalled();
  });

  it("answers 404 for an event outside the organization", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    expect((await get(`?eventId=${EVENT_ID}`)).status).toBe(404);
    expect(mocks.planner).not.toHaveBeenCalled();
  });

  it("answers 400 when year and eventId disagree", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    const response = await get(`?eventId=${EVENT_ID}&year=2026`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.planner).not.toHaveBeenCalled();
  });

  it("keeps two same-year events apart", async () => {
    mocks.resolveScope.mockImplementation(async ({ eventId }: { eventId?: string }) => ({
      status: "event",
      event: { ...event, id: eventId },
    }));
    await get(`?eventId=${EVENT_ID}`);
    await get(`?eventId=${OTHER_EVENT_ID}`);
    expect(mocks.planner.mock.calls).toEqual([
      [ORG_ID, { year: 2027, eventId: EVENT_ID }],
      [ORG_ID, { year: 2027, eventId: OTHER_EVENT_ID }],
    ]);
  });

  it("authorizes before resolving any event", async () => {
    asMember();
    expect((await get(`?eventId=${EVENT_ID}`)).status).toBe(403);
    expect(mocks.resolveScope).not.toHaveBeenCalled();
    expect(mocks.planner).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const response = await get("?eventId=not-a-uuid");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
    expect(mocks.resolveScope).not.toHaveBeenCalled();
  });
});
