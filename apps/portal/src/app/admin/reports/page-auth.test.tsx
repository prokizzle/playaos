import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockFetchAll, mockGetScope, mockLoadMealReport } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockRequireOrgContext: vi.fn(),
    mockFetchAll: vi.fn(),
    mockGetScope: vi.fn(),
    mockLoadMealReport: vi.fn(),
  }),
);

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/gates/bulk", () => ({
  fetchAllMemberReadiness: mockFetchAll,
}));

// The meals page resolves its event scope and loads rows through meal-rows (ADR-132); the scope
// kinds themselves are covered by meals/page-scope.test.tsx.
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetScope }));
vi.mock("./meals/meal-rows", () => ({ BUILD_WEEK_DAYS: 5, STRIKE_DAYS: 7, loadMealReport: mockLoadMealReport }));

const { default: ReportsIndexPage } = await import("./page");
const { default: MealsReportPage } = await import("./meals/page");
const { default: ReadinessReportPage } = await import("./readiness/page");

describe("admin reports pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockFetchAll.mockResolvedValue([]);
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockLoadMealReport.mockResolvedValue({
      status: "ready",
      burn: { start: "2026-08-30", end: "2026-09-07" },
      days: [],
    });
  });

  it("reports index gates entry with requireAdminContext (apps/portal admin layout doesn't enforce yet)", async () => {
    await ReportsIndexPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });

  it("meals report requires admin access", async () => {
    await MealsReportPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
    expect(mockLoadMealReport).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 });
  });

  it("readiness report requires admin access and passes the active year to fetchAllMemberReadiness", async () => {
    await ReadinessReportPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
    expect(mockFetchAll).toHaveBeenCalledWith("org-1", 2026);
  });

  it("readiness report lists no members when no camp year is active (playa-0i3qp.11.4.8)", async () => {
    // The page reads its year from the request scope (playa-0i3qp.11.5.8), so "no active year" is the
    // scope resolver's year_required outcome.
    mockGetScope.mockResolvedValueOnce({ kind: "year_required", reason: "no_active_year" });
    await ReadinessReportPage({ searchParams: Promise.resolve({}) });
    expect(mockFetchAll).not.toHaveBeenCalled();
  });
});
