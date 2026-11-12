import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getLogisticsSummaryMock = vi.fn();
const listDailyHeadcountMock = vi.fn();
const listUnsureDateMembersMock = vi.fn();
const getRvAmperageTotalsMock = vi.fn();
const getShelterTypeDistributionMock = vi.fn();
const getTshirtSizeTotalsMock = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  // A year with no event keeps the annual path (ADR-132); event cases live in event-scoped-reports.test.ts.
  resolveEventScope: vi.fn(async ({ year }: { year?: number }) => ({ status: "annual", year })),
}));

// Headcount and breakdowns default to the active camp year (ADR-132 rule 2).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn(async () => ({ year: 2026 })),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getLogisticsSummary: getLogisticsSummaryMock,
    listDailyHeadcount: listDailyHeadcountMock,
    listUnsureDateMembers: listUnsureDateMembersMock,
    getRvAmperageTotals: getRvAmperageTotalsMock,
    getShelterTypeDistribution: getShelterTypeDistributionMock,
    getTshirtSizeTotals: getTshirtSizeTotalsMock,
  };
});

const { logisticsRouter } = await import("../logistics");
const { errorHandler } = await import("../../../middleware/error-handler");

logisticsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["logistics:read"],
    plan: "free",
  });
});

describe("GET /logistics/summary", () => {
  it("returns the dashboard rollup for the requested year", async () => {
    getLogisticsSummaryMock.mockResolvedValueOnce({
      year: 2026,
      buildWeekCount: 12,
      confirmedBuildWeek: 8,
      strikeCrewCount: 6,
      sapAllocated: 10,
      sapAssigned: 7,
      sapRemaining: 3,
      peakAttendance: 40,
      unsureDateCount: 4,
      ticketGapCount: 2,
      vehiclePassGapCount: 5,
    });
    const res = await logisticsRouter.request("/logistics/summary?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { peakAttendance: number; sapRemaining: number };
    expect(body.peakAttendance).toBe(40);
    expect(body.sapRemaining).toBe(3);
    expect(getLogisticsSummaryMock).toHaveBeenCalledWith(ORG, 2026);
  });

  it("returns 403 when the key lacks logistics:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await logisticsRouter.request("/logistics/summary?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getLogisticsSummaryMock).not.toHaveBeenCalled();
  });
});

describe("GET /logistics/headcount", () => {
  it("lists daily headcount rows", async () => {
    listDailyHeadcountMock.mockResolvedValueOnce([
      {
        orgId: ORG,
        dateValue: "2026-08-24",
        totalPresent: 30,
        vegans: 4,
        vegetarians: 6,
        glutenFree: 2,
        dairyFree: 1,
        nutAllergies: 0,
        otherRestrictions: 0,
        unknownDates: 3,
        projectedPresent: 33,
      },
    ]);
    const res = await logisticsRouter.request("/logistics/headcount", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ totalPresent: number }> };
    expect(body.data[0].totalPresent).toBe(30);
    expect(listDailyHeadcountMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ limit: 51, offset: 0 }));
  });
});

describe("GET /logistics/unsure-dates", () => {
  it("lists attending members missing travel dates", async () => {
    listUnsureDateMembersMock.mockResolvedValueOnce([
      {
        id: "mcy-1",
        orgId: ORG,
        userId: "44444444-4444-4444-8444-444444444444",
        year: 2026,
        arrivalDate: null,
        departureDate: "2026-09-01",
      },
    ]);
    const res = await logisticsRouter.request("/logistics/unsure-dates?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listUnsureDateMembersMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ year: 2026, limit: 51, offset: 0 }),
    );
  });
});

describe("GET /logistics/unsure-dates without a scope (playa-0i3qp.11.100)", () => {
  it("reads the configured camp year rather than every year", async () => {
    listUnsureDateMembersMock.mockResolvedValueOnce([]);
    const res = await logisticsRouter.request("/logistics/unsure-dates", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listUnsureDateMembersMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026 }));
  });
});

describe("GET /logistics/breakdowns (PLA-1342)", () => {
  it("bundles the RV, shelter and t-shirt views", async () => {
    getRvAmperageTotalsMock.mockResolvedValueOnce([{ orgId: ORG, amperage: "30", rvCount: 2, totalLengthFt: 40 }]);
    getShelterTypeDistributionMock.mockResolvedValueOnce([
      { orgId: ORG, shelterType: "rv", shelterCount: 2, totalCapacity: 4, currentOccupants: 3 },
    ]);
    getTshirtSizeTotalsMock.mockResolvedValueOnce([{ orgId: ORG, size: "M", count: 5 }]);

    const res = await logisticsRouter.request("/logistics/breakdowns", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      eventId: null,
      rvAmperage: [{ orgId: ORG, amperage: "30", rvCount: 2, totalLengthFt: 40 }],
      shelterTypes: [{ orgId: ORG, shelterType: "rv", shelterCount: 2, totalCapacity: 4, currentOccupants: 3 }],
      tshirtSizes: [{ orgId: ORG, size: "M", count: 5 }],
    });
    expect(getRvAmperageTotalsMock).toHaveBeenCalledWith(ORG);
    expect(getShelterTypeDistributionMock).toHaveBeenCalledWith(ORG);
    expect(getTshirtSizeTotalsMock).toHaveBeenCalledWith(ORG);
  });

  it("returns 403 without the logistics:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await logisticsRouter.request("/logistics/breakdowns", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});
