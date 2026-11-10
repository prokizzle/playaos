import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetRequestEventScope, mockScopeUnavailable, mockRedirect } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockScopeUnavailable: vi.fn(() => null),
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

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetRequestEventScope,
  eventScopeToken: () => "token",
}));
// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));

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

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./actions", () => ({
  createScholarshipFromForm: vi.fn(),
  deleteScholarshipFromForm: vi.fn(),
  markScholarshipExpired: vi.fn(),
  markScholarshipUsed: vi.fn(),
}));

const { default: AdminScholarshipsPage } = await import("./page");

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

describe("admin scholarships page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetRequestEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
  });

  it("redirects to /admin when finance role is missing (§V.V2)", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(AdminScholarshipsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/admin");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
  });

  it("calls hasAdminRole BEFORE requireAdminContext (gate ordering)", async () => {
    await AdminScholarshipsPage({ searchParams: Promise.resolve({}) });
    const gate = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctx = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gate).toBeLessThan(ctx);
  });

  it("renders the scope-unavailable state when the camp has no active year (§V.V3)", async () => {
    const tree = (await AdminScholarshipsPage({ searchParams: Promise.resolve({}) })) as {
      props: { children: unknown[] };
    };
    const unavailable = tree.props.children.find(
      (child) => (child as { type?: unknown })?.type === mockScopeUnavailable,
    ) as { props: Record<string, unknown> } | undefined;
    expect(unavailable?.props).toMatchObject({
      scope: { kind: "year_required", reason: "no_active_year" },
      action: "/admin/scholarships",
    });
    expect(collectText(tree)).toContain("Scholarships");
  });
});
