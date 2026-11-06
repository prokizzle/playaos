import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getYearFinanceSummaryMock = vi.fn();
const listCampYearsWithCountsMock = vi.fn();
const getExportPreviewCountsMock = vi.fn();
const getOperationalCampYearMock = vi.fn();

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
    getYearFinanceSummary: getYearFinanceSummaryMock,
    listCampYearsWithCounts: listCampYearsWithCountsMock,
    getExportPreviewCounts: getExportPreviewCountsMock,
    getOperationalCampYear: getOperationalCampYearMock,
  };
});

const { bookkeepingRouter } = await import("../bookkeeping");
const { errorHandler } = await import("../../../middleware/error-handler");

bookkeepingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["bookkeeping:read"],
    plan: "free",
  });
});

describe("GET /bookkeeping/summary", () => {
  it("returns the year's financial summary scoped to the key's org", async () => {
    getYearFinanceSummaryMock.mockResolvedValueOnce({
      year: 2026,
      revenue: 12000,
      paymentCount: 40,
      budgetTotal: 15000,
      budgetSpent: 9000,
      vendorPaid: 3000,
      vendorOutstanding: 500,
      vendorCount: 6,
      memberCount: 42,
    });
    const res = await bookkeepingRouter.request("/bookkeeping/summary?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { year: number; revenue: string };
    expect(body.year).toBe(2026);
    expect(body.revenue).toBe("12000");
    expect(getYearFinanceSummaryMock).toHaveBeenCalledWith(ORG, 2026);
  });

  it("returns 403 when the key lacks bookkeeping:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await bookkeepingRouter.request("/bookkeeping/summary?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getYearFinanceSummaryMock).not.toHaveBeenCalled();
  });
});

describe("GET /bookkeeping/years (PLA-1345)", () => {
  it("lists camp years with counts", async () => {
    listCampYearsWithCountsMock.mockResolvedValueOnce([
      { year: 2026, status: "active", memberCount: 42, dateCount: 7 },
    ]);
    const res = await bookkeepingRouter.request("/bookkeeping/years", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ year: 2026, status: "active", memberCount: 42, dateCount: 7 }] });
    expect(listCampYearsWithCountsMock).toHaveBeenCalledWith(ORG);
  });
});

describe("GET /bookkeeping/export-preview (PLA-1345)", () => {
  it("resolves the operational year when none is given", async () => {
    getOperationalCampYearMock.mockResolvedValueOnce(2026);
    getExportPreviewCountsMock.mockResolvedValueOnce({ memberCount: 42, menuCount: 5, shelterCount: 9 });
    const res = await bookkeepingRouter.request("/bookkeeping/export-preview", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ year: 2026, eventId: null, memberCount: 42, menuCount: 5, shelterCount: 9 });
    expect(getExportPreviewCountsMock).toHaveBeenCalledWith(ORG, 2026);
  });

  it("uses an explicit year without resolving the operational year", async () => {
    getExportPreviewCountsMock.mockResolvedValueOnce({ memberCount: 1, menuCount: 0, shelterCount: 0 });
    await bookkeepingRouter.request("/bookkeeping/export-preview?year=2025", { headers: AUTH_HEADER });
    expect(getOperationalCampYearMock).not.toHaveBeenCalled();
    expect(getExportPreviewCountsMock).toHaveBeenCalledWith(ORG, 2025);
  });
});
