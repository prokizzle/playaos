import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetActiveYear, mockRedirect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetActiveYear: vi.fn(),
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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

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
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetActiveYear.mockResolvedValue(null);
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

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await AdminScholarshipsPage({ searchParams: Promise.resolve({}) });
    expect(collectText(tree)).toContain("No active camp year");
  });
});
