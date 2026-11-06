import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getDashboardMetricsMock = vi.fn();
const getBuildStrikeReportMock = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  // A year with no event keeps the annual path (ADR-132); event cases live in event-scoped-reports.test.ts.
  resolveEventScope: vi.fn(async ({ year }: { year?: number }) => ({ status: "annual", year })),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getDashboardMetrics: getDashboardMetricsMock,
    getBuildStrikeReport: getBuildStrikeReportMock,
  };
});

const { reportsRouter } = await import("../reports");
const { errorHandler } = await import("../../../middleware/error-handler");

reportsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["reports:read"],
    plan: "free",
  });
});

describe("GET /reports/dashboard", () => {
  it("returns dashboard metrics scoped to the key's org", async () => {
    getDashboardMetricsMock.mockResolvedValueOnce({
      year: 2026,
      asOf: "2026-08-17",
      totalHeadcount: 50,
      memberCount: 45,
      adminCount: 5,
      pendingApplications: 3,
      totalCollected: 12000,
      unpaidMembers: 4,
      upcomingShifts: 8,
      availableShelters: 2,
      openInvites: 1,
      confirmedBuildWeek: 20,
      strikeCrewCount: 10,
      nextUpCount: 2,
      nextUpTitle: "Gate open",
    });
    const res = await reportsRouter.request("/reports/dashboard?year=2026&asOf=2026-08-17", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { year: number; memberCount: number };
    expect(body.year).toBe(2026);
    expect(body.memberCount).toBe(45);
    expect(getDashboardMetricsMock).toHaveBeenCalledWith(ORG, 2026, "2026-08-17");
  });

  it("returns 403 when the key lacks reports:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await reportsRouter.request("/reports/dashboard?year=2026&asOf=2026-08-17", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getDashboardMetricsMock).not.toHaveBeenCalled();
  });
});

describe("GET /reports/build-strike (PLA-1343)", () => {
  it("lists build/strike availability scoped to the key's org", async () => {
    getBuildStrikeReportMock.mockResolvedValueOnce([
      {
        userId: "44444444-4444-4444-8444-444444444444",
        name: "Ada Lovelace",
        email: "ada@example.com",
        isBuildWeek: true,
        isStrike: null,
        buildArrivalDate: "2026-08-24",
        departureDate: null,
        appBuildArrival: "2026-08-24",
        appBuildSkills: "Carpentry",
        appStrikeDeparture: null,
        appStrikeHelp: null,
      },
    ]);

    const res = await reportsRouter.request("/reports/build-strike?year=2026", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    expect(getBuildStrikeReportMock).toHaveBeenCalledWith(ORG, 2026);
    const body = (await res.json()) as { data: Array<{ name: string; isBuildWeek: boolean | null }> };
    expect(body.data[0]).toMatchObject({ name: "Ada Lovelace", isBuildWeek: true });
  });

  it("returns 403 without the reports:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await reportsRouter.request("/reports/build-strike?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getBuildStrikeReportMock).not.toHaveBeenCalled();
  });
});
