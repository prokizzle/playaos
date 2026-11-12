import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * ADR-132 contract for the logistics, reports and bookkeeping reads (playa-0i3qp.11.3.8):
 * explicit eventId, unambiguous year-only, ambiguous year-only (409 EVENT_REQUIRED), foreign
 * eventId (404), and two same-year events that never share a response.
 */

const db = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  getLogisticsSummary: vi.fn(),
  getEventLogisticsSummary: vi.fn(),
  listDailyHeadcount: vi.fn(),
  getEventDailyHeadcount: vi.fn(),
  getRvAmperageTotals: vi.fn(),
  getShelterTypeDistribution: vi.fn(),
  getTshirtSizeTotals: vi.fn(),
  getEventRvAmperageTotals: vi.fn(),
  getEventShelterTypeDistribution: vi.fn(),
  getEventTshirtSizeTotals: vi.fn(),
  listUnsureDateMembers: vi.fn(),
  listEventUnsureDateMembers: vi.fn(),
  getDashboardMetrics: vi.fn(),
  getEventDashboardMetrics: vi.fn(),
  getBuildStrikeReport: vi.fn(),
  getEventBuildStrikeReport: vi.fn(),
  getAnnualYearFinanceSummary: vi.fn(),
  getEventFinanceSummary: vi.fn(),
  getExportPreviewCounts: vi.fn(),
  getEventExportPreviewCounts: vi.fn(),
}));
const { resolveScopeMock, activeYearMock } = vi.hoisted(() => ({
  resolveScopeMock: vi.fn(),
  activeYearMock: vi.fn(),
}));

vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  ...db,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: activeYearMock,
  getPlanningYear: vi.fn().mockResolvedValue(null),
}));

const { logisticsRouter } = await import("../logistics");
const { reportsRouter } = await import("../reports");
const { bookkeepingRouter } = await import("../bookkeeping");
const { errorHandler } = await import("../../../middleware/error-handler");

const app = new OpenAPIHono();
app.onError(errorHandler);
app.route("/", logisticsRouter);
app.route("/", reportsRouter);
app.route("/", bookkeepingRouter);

const ORG = "11111111-1111-4111-8111-111111111111";
const MAIN = "22222222-2222-4222-8222-222222222222";
const REGIONAL = "33333333-3333-4333-8333-333333333333";
const FOREIGN = "44444444-4444-4444-8444-444444444444";
const eventRow = (id: string, name: string) => ({ id, name, slug: name, startDate: "2027-08-29", endDate: null });
const EVENTS: Record<string, ReturnType<typeof eventRow>> = {
  [MAIN]: eventRow(MAIN, "burn-2027"),
  [REGIONAL]: eventRow(REGIONAL, "regional-2027"),
};

const get = async (path: string): Promise<Response> =>
  app.request(path, { headers: { Authorization: "Bearer pk_live_test" } });

/** Event-path reads answer with whichever event id they were called with, so mixing would show. */
function stubEventReads() {
  db.getEventLogisticsSummary.mockImplementation(async (_org, eventId: string, year: number) => ({
    year,
    peakAttendance: eventId === MAIN ? 40 : 9,
  }));
  db.getEventDailyHeadcount.mockImplementation(async (_org, eventId: string) => [
    { orgId: ORG, eventId, dateValue: "2027-08-29", totalPresent: eventId === MAIN ? 40 : 9 },
  ]);
  for (const read of [db.getEventRvAmperageTotals, db.getEventShelterTypeDistribution, db.getEventTshirtSizeTotals]) {
    read.mockImplementation(async (_org, eventId: string) => [
      { orgId: ORG, eventId, count: eventId === MAIN ? 2 : 1 },
    ]);
  }
  db.listEventUnsureDateMembers.mockImplementation(async (_org, eventId: string) => [
    { id: `participation-${eventId}`, orgId: ORG, userId: eventId, arrivalDate: null, departureDate: null },
  ]);
  db.getEventDashboardMetrics.mockImplementation(async (_org, eventId: string, year: number, asOf: string) => ({
    year,
    asOf,
    pendingApplications: eventId === MAIN ? 4 : 1,
  }));
  db.getEventBuildStrikeReport.mockImplementation(async (_org, eventId: string) => [{ userId: eventId }]);
  db.getEventFinanceSummary.mockImplementation(async (_org, eventId: string) => ({
    duesCollected: eventId === MAIN ? "125.50" : "10.00",
    duesPaymentCount: 3,
    budgeted: "900.00",
    spent: "245.25",
    budgetRemaining: "654.75",
    vendorsWithPayments: 2,
    vendorPaid: "100.00",
    vendorOutstanding: "50.00",
    confirmedParticipants: eventId === MAIN ? 30 : 5,
    attendingParticipants: 20,
  }));
  db.getEventExportPreviewCounts.mockImplementation(async (_org, eventId: string) => ({
    memberCount: eventId === MAIN ? 30 : 5,
    menuCount: 1,
    shelterCount: 1,
  }));
}

/** Every listed operation with its event-path read and its annual-path read. */
const OPERATIONS = [
  { path: "/logistics/summary", event: db.getEventLogisticsSummary, annual: db.getLogisticsSummary },
  { path: "/logistics/headcount", event: db.getEventDailyHeadcount, annual: db.listDailyHeadcount },
  { path: "/logistics/breakdowns", event: db.getEventRvAmperageTotals, annual: db.getRvAmperageTotals },
  { path: "/logistics/unsure-dates", event: db.listEventUnsureDateMembers, annual: db.listUnsureDateMembers },
  { path: "/reports/dashboard?asOf=2027-06-01", event: db.getEventDashboardMetrics, annual: db.getDashboardMetrics },
  { path: "/reports/build-strike", event: db.getEventBuildStrikeReport, annual: db.getBuildStrikeReport },
  { path: "/bookkeeping/summary", event: db.getEventFinanceSummary, annual: db.getAnnualYearFinanceSummary },
  {
    path: "/bookkeeping/export-preview",
    event: db.getEventExportPreviewCounts,
    annual: db.getExportPreviewCounts,
  },
] as const;
const withParams = (path: string, query: string) => `${path}${path.includes("?") ? "&" : "?"}${query}`;

beforeEach(() => {
  for (const mock of Object.values(db)) mock.mockReset();
  db.validateApiKey.mockResolvedValue({
    orgId: ORG,
    keyId: "55555555-5555-4555-8555-555555555555",
    scopes: ["logistics:read", "reports:read", "bookkeeping:read"],
    plan: "free",
  });
  activeYearMock.mockReset();
  activeYearMock.mockResolvedValue({ year: 2027 });
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async ({ orgId, year, eventId }) => {
    if (orgId !== ORG) throw new Error("resolver must receive the key's org");
    if (eventId)
      return EVENTS[eventId] ? { status: "event", event: EVENTS[eventId] } : { status: "event_not_found", eventId };
    return { status: "annual", year };
  });
  stubEventReads();
  db.getLogisticsSummary.mockResolvedValue({ year: 2026 });
  db.listDailyHeadcount.mockResolvedValue([]);
  db.getRvAmperageTotals.mockResolvedValue([]);
  db.getShelterTypeDistribution.mockResolvedValue([]);
  db.getTshirtSizeTotals.mockResolvedValue([]);
  db.listUnsureDateMembers.mockResolvedValue([]);
  db.getDashboardMetrics.mockResolvedValue({ year: 2026 });
  db.getBuildStrikeReport.mockResolvedValue([]);
  db.getAnnualYearFinanceSummary.mockResolvedValue({
    year: 2026,
    revenue: 1,
    paymentCount: 1,
    budgetTotal: 1,
    budgetSpent: 1,
    vendorPaid: 1,
    vendorOutstanding: 1,
    vendorCount: 1,
    memberCount: 1,
  });
  db.getExportPreviewCounts.mockResolvedValue({ memberCount: 1, menuCount: 1, shelterCount: 1 });
});

describe.each(OPERATIONS)("$path (ADR-132)", ({ path, event, annual }) => {
  it("reads an explicit eventId on the event path", async () => {
    const res = await get(withParams(path, `eventId=${MAIN}`));
    expect(res.status).toBe(200);
    expect(event).toHaveBeenCalledWith(ORG, MAIN, ...event.mock.calls[0].slice(2));
    expect(annual).not.toHaveBeenCalled();
    expect(resolveScopeMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, eventId: MAIN }));
  });

  it("resolves an unambiguous year-only request to its single event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: EVENTS[MAIN] });
    expect((await get(withParams(path, "year=2027"))).status).toBe(200);
    expect(event.mock.calls[0]?.[1]).toBe(MAIN);
    expect(annual).not.toHaveBeenCalled();
  });

  it("keeps the annual read for a year with no event", async () => {
    expect((await get(withParams(path, "year=2027"))).status).toBe(200);
    expect(annual).toHaveBeenCalled();
    expect(event).not.toHaveBeenCalled();
  });

  it("answers 409 EVENT_REQUIRED with the candidates for an ambiguous year", async () => {
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [EVENTS[MAIN], EVENTS[REGIONAL]],
    });
    const res = await get(withParams(path, "year=2027"));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string; details: { year: number; candidates: { id: string }[] } };
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((candidate) => candidate.id)).toEqual([MAIN, REGIONAL]);
    expect(event).not.toHaveBeenCalled();
    expect(annual).not.toHaveBeenCalled();
  });

  it("rejects an eventId from another organization with 404", async () => {
    const res = await get(withParams(path, `eventId=${FOREIGN}`));
    expect(res.status).toBe(404);
    expect(event).not.toHaveBeenCalled();
    expect(annual).not.toHaveBeenCalled();
  });

  it("rejects a year that disagrees with eventId", async () => {
    resolveScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: MAIN, year: 2026 });
    expect((await get(withParams(path, `eventId=${MAIN}&year=2026`))).status).toBe(400);
    expect(event).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const res = await get(withParams(path, "eventId=not-a-uuid"));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
  });

  it("never mixes two events from the same year", async () => {
    const [main, regional] = await Promise.all([
      get(withParams(path, `eventId=${MAIN}`)).then((res) => res.text()),
      get(withParams(path, `eventId=${REGIONAL}`)).then((res) => res.text()),
    ]);
    expect(event.mock.calls.map((call) => call[1]).sort()).toEqual([MAIN, REGIONAL]);
    expect(main).not.toBe(regional);
    expect(main).not.toContain(REGIONAL);
    expect(regional).not.toContain(MAIN);
  });
});

describe.each([
  "/logistics/summary",
  "/reports/dashboard?asOf=2027-06-01",
  "/reports/build-strike",
  "/bookkeeping/summary",
])("%s requires a scope", (path) => {
  it("answers 400 when neither year nor eventId is sent, without resolving a default year", async () => {
    const res = await get(path);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(resolveScopeMock).not.toHaveBeenCalled();
    expect(activeYearMock).not.toHaveBeenCalled();
  });
});

describe("event payload shapes", () => {
  it("logistics summary passes the event's start year and labels the event", async () => {
    const res = await get(`/logistics/summary?eventId=${MAIN}`);
    expect(await res.json()).toEqual({ year: 2027, peakAttendance: 40, eventId: MAIN });
    expect(db.getEventLogisticsSummary).toHaveBeenCalledWith(ORG, MAIN, 2027);
  });

  it("headcount pages the event projection and drops the projection's event id", async () => {
    const res = await get(`/logistics/headcount?eventId=${MAIN}&limit=1`);
    expect(await res.json()).toEqual({
      data: [{ orgId: ORG, dateValue: "2027-08-29", totalPresent: 40 }],
      nextCursor: null,
    });
  });

  it("breakdowns label the event and read all three event projections", async () => {
    const res = await get(`/logistics/breakdowns?eventId=${REGIONAL}`);
    expect(await res.json()).toEqual({
      eventId: REGIONAL,
      rvAmperage: [{ orgId: ORG, count: 1 }],
      shelterTypes: [{ orgId: ORG, count: 1 }],
      tshirtSizes: [{ orgId: ORG, count: 1 }],
    });
  });

  it("unsure dates carry the resolved year on event rows", async () => {
    const res = await get(`/logistics/unsure-dates?eventId=${MAIN}`);
    expect(((await res.json()) as { data: { year: number }[] }).data[0]?.year).toBe(2027);
  });

  it("dashboard passes asOf through to the event read", async () => {
    await get(`/reports/dashboard?eventId=${MAIN}&asOf=2027-06-01`);
    expect(db.getEventDashboardMetrics).toHaveBeenCalledWith(ORG, MAIN, 2027, "2027-06-01");
  });

  it("bookkeeping summary maps the event finance rollup onto the published shape", async () => {
    const res = await get(`/bookkeeping/summary?eventId=${MAIN}`);
    expect(await res.json()).toEqual({
      year: 2027,
      eventId: MAIN,
      revenue: "125.5",
      paymentCount: 3,
      budgetTotal: "900",
      budgetSpent: "245.25",
      vendorPaid: "100",
      vendorOutstanding: "50",
      vendorCount: 2,
      memberCount: 30,
    });
  });

  it("export preview resolves its default year like a year-only request", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: EVENTS[REGIONAL] });
    const res = await get("/bookkeeping/export-preview");
    expect(await res.json()).toEqual({ year: 2027, eventId: REGIONAL, memberCount: 5, menuCount: 1, shelterCount: 1 });
    expect(resolveScopeMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }));
  });
});

describe("active-year logistics views", () => {
  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s resolves the active year and keeps the annual view when it has no event",
    async (path) => {
      expect((await get(path)).status).toBe(200);
      expect(resolveScopeMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, year: 2027 }));
      expect(db.getEventDailyHeadcount).not.toHaveBeenCalled();
      expect(db.getEventRvAmperageTotals).not.toHaveBeenCalled();
    },
  );

  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s keeps the annual view when no active year is configured",
    async (path) => {
      activeYearMock.mockResolvedValue(null);
      expect((await get(path)).status).toBe(200);
      expect(resolveScopeMock).not.toHaveBeenCalled();
    },
  );

  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s reads the active year's single event when no scope is sent",
    async (path) => {
      resolveScopeMock.mockResolvedValue({ status: "event", event: EVENTS[REGIONAL] });
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(JSON.stringify(await res.json())).not.toContain(MAIN);
      expect(db.listDailyHeadcount).not.toHaveBeenCalled();
      expect(db.getRvAmperageTotals).not.toHaveBeenCalled();
    },
  );

  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s is 409 EVENT_REQUIRED with no scope when the active year has two events",
    async (path) => {
      resolveScopeMock.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [EVENTS[MAIN], EVENTS[REGIONAL]],
      });
      const res = await get(path);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
      expect(db.listDailyHeadcount).not.toHaveBeenCalled();
      expect(db.getRvAmperageTotals).not.toHaveBeenCalled();
    },
  );

  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s reads an undated event by eventId alone, since its projections need no year",
    async (path) => {
      resolveScopeMock.mockResolvedValue({ status: "event", event: { ...EVENTS[REGIONAL], startDate: null } });
      const res = await get(`${path}?eventId=${REGIONAL}`);
      expect(res.status).toBe(200);
      expect(db.listDailyHeadcount).not.toHaveBeenCalled();
      expect(db.getRvAmperageTotals).not.toHaveBeenCalled();
    },
  );

  it("/reports/build-strike reads an undated event by eventId alone, since the report needs no year", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...EVENTS[REGIONAL], startDate: null } });
    const res = await get(`/reports/build-strike?eventId=${REGIONAL}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ eventId: REGIONAL, data: [{ userId: REGIONAL }] });
    expect(db.getBuildStrikeReport).not.toHaveBeenCalled();
  });

  it.each(["/logistics/headcount", "/logistics/breakdowns"])(
    "%s refuses an annual year that is not the active camp year",
    async (path) => {
      const res = await get(`${path}?year=2025`);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "VALIDATION", details: { fields: { year: expect.any(String) } } });
      expect(db.listDailyHeadcount).not.toHaveBeenCalled();
      expect(db.getRvAmperageTotals).not.toHaveBeenCalled();
    },
  );
});
