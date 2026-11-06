import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetActiveYear, mockGetPlanningYear, mockRedirect } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockGetPlanningYear: vi.fn(),
    mockRedirect: vi.fn((path: string) => {
      throw new Error(`REDIRECT:${path}`);
    }),
  }),
);

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
  getPlanningYear: mockGetPlanningYear,
}));

// Schema module intentionally NOT mocked — pgTable refs are import-safe
// and a partial mock breaks relations.ts (oauthClients etc.).

// DB calls aren't exercised in the gate paths under test (page redirects
// or short-circuits to NoActiveYearBanner before any select fires), so a
// throw-on-any-use mock is enough to assert the gate runs first.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db client should not be touched in gate-only tests");
      },
    },
  ),
}));

// portal-infra/cache and errors/logger are mocked at the module boundary
// because the subpath-exports map doesn't survive vitest's Node resolver.
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminBudget: vi.fn() },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

const BANNER_TAG = Symbol("no-active-year-banner");

vi.mock("@playa-os/portal-ui/admin/no-active-year-banner", () => ({
  NoActiveYearBanner: Object.assign(() => null, { __tag: BANNER_TAG }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./budget-item-form", () => ({
  BudgetItemForm: () => null,
}));

const { default: AdminBudgetPage } = await import("./page");

/** Walk the JSX tree to find the first element whose `type.__tag` matches. */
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

describe("admin budget page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetPlanningYear.mockResolvedValue(null);
  });

  it("redirects to /admin when finance role is missing", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(AdminBudgetPage()).rejects.toThrow("REDIRECT:/admin");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
  });

  it("calls hasAdminRole BEFORE requireAdminContext (gate ordering)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    await AdminBudgetPage();
    const gateOrder = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(ctxOrder);
  });

  it("renders the NoActiveYearBanner when no active year exists", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    mockGetPlanningYear.mockResolvedValueOnce({ year: 2027 });
    const tree = await AdminBudgetPage();
    const banner = findByTag(tree, BANNER_TAG);
    expect(banner).not.toBeNull();
    expect((banner?.props as { hasPlanningYear?: boolean })?.hasPlanningYear).toBe(true);
  });
});
