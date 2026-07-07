import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockFetchAll, mockSelect, mockGetActiveYear } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockRequireOrgContext: vi.fn(),
    mockFetchAll: vi.fn(),
    mockSelect: vi.fn(),
    mockGetActiveYear: vi.fn(),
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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

const { default: ReportsIndexPage } = await import("./page");
const { default: MealsReportPage } = await import("./meals/page");
const { default: ReadinessReportPage } = await import("./readiness/page");

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockResolvedValue(result);
  return query;
}

describe("admin reports pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockFetchAll.mockResolvedValue([]);
    mockSelect.mockImplementation(() => makeQuery([]));
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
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
  });

  it("readiness report requires admin access and forwards orgId to fetchAllMemberReadiness", async () => {
    await ReadinessReportPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
    expect(mockFetchAll).toHaveBeenCalledWith("org-1");
  });

  it("meals report renders empty-state when no active camp year is configured (no server-clock fallback)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    await MealsReportPage();
    // dbAdmin.select() is the row-fetch; with no active year we must not even
    // run a query, so the select fn should never be called.
    expect(mockSelect).not.toHaveBeenCalled();
  });
});
