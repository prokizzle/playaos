import type { ReactElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockHasAdminRole,
  mockGetActiveYear,
  mockGetPlanningYears,
  mockUnverifiedImportedYears,
  mockHasNoCampYears,
  mockRedirect,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockUnverifiedImportedYears: vi.fn(),
  mockGetPlanningYears: vi.fn(),
  mockHasNoCampYears: vi.fn(),
  mockRedirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: mockGetActiveYear,
  getPlanningYears: mockGetPlanningYears,
  hasNoCampYears: mockHasNoCampYears,
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/settings/camp-year-import-intent", () => ({
  unverifiedImportedYears: mockUnverifiedImportedYears,
}));

vi.mock("@playa-os/portal-data/queries/year-financial-summary", () => ({
  getCampYearFinanceSummary: vi.fn(),
}));

const BANNER_TAG = Symbol("no-active-year-banner");

vi.mock("@playa-os/portal-ui/admin/no-active-year-banner", () => ({
  NoActiveYearBanner: Object.assign(() => null, { __tag: BANNER_TAG }),
}));

vi.mock("./components/close-year-button", () => ({
  CloseYearButton: () => null,
}));

const FEE_TAG = Symbol("fee-tier-reminder");
vi.mock("./components/fee-tier-reminder", () => ({
  FeeTierReminder: Object.assign(() => null, { __tag: FEE_TAG }),
}));

const ACTIVATE_TAG = Symbol("activate-year-button");
vi.mock("./components/activate-year-button", () => ({
  ActivateYearButton: Object.assign(() => null, { __tag: ACTIVATE_TAG }),
}));

vi.mock("./components/export-button", () => ({
  ExportButton: () => null,
}));

vi.mock("./components/year-summary-cards", () => ({
  YearSummaryCards: () => null,
}));

const { default: BookkeepingPage } = await import("./page");

function findByTag(node: unknown, tag: symbol): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  const el = node as ReactElement & { type?: { __tag?: symbol } };
  if (el.type && (el.type as { __tag?: symbol }).__tag === tag) return el;
  const children = (el.props as { children?: unknown })?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const hit = findByTag(child, tag);
      if (hit) return hit;
    }
  } else if (children) {
    return findByTag(children, tag);
  }
  return null;
}

describe("admin bookkeeping page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetPlanningYears.mockResolvedValue([]);
    mockUnverifiedImportedYears.mockResolvedValue([]);
    mockHasNoCampYears.mockResolvedValue(false);
  });

  it("redirects to /admin/dashboard when finance role is missing", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(BookkeepingPage()).rejects.toThrow("REDIRECT:/admin/dashboard");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
  });

  it("calls hasAdminRole BEFORE requireAdminContext (gate ordering)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    await BookkeepingPage();
    const gateOrder = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(ctxOrder);
  });

  it("renders the NoActiveYearBanner when no active year exists", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    mockGetPlanningYears.mockResolvedValueOnce([2027]);
    mockUnverifiedImportedYears.mockResolvedValueOnce([2027]);
    const tree = await BookkeepingPage();
    const banner = findByTag(tree, BANNER_TAG);
    expect(banner).not.toBeNull();
    expect((banner?.props as { hasPlanningYear?: boolean })?.hasPlanningYear).toBe(true);
    const button = findByTag((banner?.props as { action?: unknown })?.action, ACTIVATE_TAG);
    expect(button?.props).toMatchObject({ year: 2027, importUnverified: true });
  });

  it("sends the admin to Camp Years to choose when several years are in planning", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    mockGetPlanningYears.mockResolvedValueOnce([2028, 2027]);
    const banner = findByTag(await BookkeepingPage(), BANNER_TAG);
    const action = (banner?.props as { action?: unknown })?.action as ReactElement<{
      children: ReactElement<{ href: string }>;
    }>;
    expect(findByTag(action, ACTIVATE_TAG)).toBeNull();
    expect(action.props.children.props.href).toBe("/admin/settings/years");
  });

  it("leaves the banner's own link to Camp Years when every year is finalized", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const banner = findByTag(await BookkeepingPage(), BANNER_TAG);
    expect(banner?.props).toEqual({ hasPlanningYear: false, action: undefined });
  });

  it("reminds about the active year's fee tiers", async () => {
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "member" });
    const reminder = findByTag(await BookkeepingPage(), FEE_TAG);
    // The finance delegate is scoped as an organizer, as on the other finance pages.
    expect(reminder?.props).toEqual({ actor: { orgId: "org-1", profileId: "p-1", role: "admin" }, year: 2026 });
  });
});
