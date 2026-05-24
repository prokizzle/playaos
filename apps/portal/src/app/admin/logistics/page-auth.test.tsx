import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/client", () => ({
  db: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/portal-ui/ui/section-card", () => ({
  SectionCard: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@playa-os/portal-ui/ui/stat-card", () => ({
  StatCard: () => null,
}));

const { default: LogisticsPage } = await import("./page");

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

describe("admin logistics page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue(null);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await LogisticsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    await LogisticsPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await LogisticsPage();
    expect(collectText(tree)).toContain("No active camp year");
  });
});
