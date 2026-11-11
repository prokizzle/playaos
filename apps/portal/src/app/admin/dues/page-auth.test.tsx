import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetRequestEventScope, mockGetPlanningYear, mockRedirect } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockGetPlanningYear: vi.fn(),
    mockRedirect: vi.fn((path: string) => {
      throw new Error(`REDIRECT:${path}`);
    }),
  }));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetRequestEventScope }));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getPlanningYear: mockGetPlanningYear }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

const BANNER_TAG = Symbol("no-active-year-banner");

vi.mock("@playa-os/portal-ui/admin/no-active-year-banner", () => ({
  NoActiveYearBanner: Object.assign(() => null, { __tag: BANNER_TAG }),
}));

vi.mock("@playa-os/portal-ui/admin/unpaid-members", () => ({
  UnpaidMembers: () => null,
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./actions", () => ({
  sendPaymentNudge: vi.fn(),
  sendBulkPaymentNudge: vi.fn(),
}));

const { default: AdminDuesPage } = await import("./page");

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

describe("admin dues page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetRequestEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    mockGetPlanningYear.mockResolvedValue(null);
  });

  it("redirects to /admin when finance role is missing", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(AdminDuesPage()).rejects.toThrow("REDIRECT:/admin");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
  });

  it("calls hasAdminRole BEFORE requireAdminContext (gate ordering)", async () => {
    await AdminDuesPage();
    const gateOrder = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(ctxOrder);
  });

  it("renders NoActiveYearBanner when no active year exists", async () => {
    mockGetPlanningYear.mockResolvedValueOnce({ year: 2027 });
    const tree = await AdminDuesPage();
    const banner = findByTag(tree, BANNER_TAG);
    expect(banner).not.toBeNull();
    expect((banner?.props as { hasPlanningYear?: boolean })?.hasPlanningYear).toBe(true);
  });
});
