import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetScope, mockRedirect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetScope: vi.fn(),
  mockRedirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: vi.fn(),
  resolveRenderedEventScope: vi.fn(),
}));
vi.mock("@/components/event-required-notice", () => ({ EventRequiredNotice: () => null }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

// Schema module intentionally NOT mocked — pgTable refs are import-safe
// and a partial mock breaks relations.ts (oauthClients etc.).

// DB calls aren't exercised in the gate paths under test (page redirects
// or short-circuits to the year-required notice before any select fires), so a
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

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { type?: unknown; props?: { children?: unknown } };
    // Render plain function components (local headers/notices) so their text is visible.
    if (typeof el.type === "function") return collectText((el.type as (p: unknown) => unknown)(el.props ?? {}));
    return collectText(el.props?.children);
  }
  return "";
}

describe("admin budget page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
  });

  it("redirects to /admin when finance role is missing", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(AdminBudgetPage()).rejects.toThrow("REDIRECT:/admin");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
  });

  it("calls hasAdminRole BEFORE requireAdminContext (gate ordering)", async () => {
    await AdminBudgetPage();
    const gateOrder = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(ctxOrder);
  });

  it("renders a setup message without touching the db when no camp year is configured", async () => {
    const tree = await AdminBudgetPage();
    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "admin-1", role: "admin" }, "manage");
    expect(collectText(tree)).toContain("No active camp year");
  });

  it("answers 404 for an explicit event the admin cannot use", async () => {
    mockGetScope.mockResolvedValueOnce({ kind: "event_not_found" });
    const tree = await AdminBudgetPage();
    expect(() => collectText(tree)).toThrow("NEXT_NOT_FOUND");
  });
});
