import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockSelect, mockGetActiveCampYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetActiveCampYear: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: mockGetActiveCampYear,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: mockSelect,
  },
}));

vi.mock("./meals-section", () => ({
  MealsSection: () => null,
}));

const { default: HeadcountsPage } = await import("./page");
const { default: DietaryHeadcountPage } = await import("./dietary/page");
const { default: ArrivalsHeadcountPage } = await import("./arrivals/page");
const { default: TshirtHeadcountPage } = await import("./tshirts/page");
const { default: HeadcountDetailPage } = await import("./[date]/page");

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

describe("admin headcount pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockSelect.mockImplementation(() => makeQuery([]));
  });

  it.each([
    ["index", () => HeadcountsPage()],
    ["dietary", () => DietaryHeadcountPage()],
    ["arrivals", () => ArrivalsHeadcountPage()],
    ["tshirts", () => TshirtHeadcountPage()],
    ["date detail", () => HeadcountDetailPage({ params: Promise.resolve({ date: "2026-08-25" }) })],
  ])("requires admin access for the %s page", async (_name, loadPage) => {
    await loadPage();

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });
});
