import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockSelect, mockRedirect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockSelect: vi.fn(),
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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

vi.mock("@playaos/ui-kit", () => ({
  PageHeader: ({ title }: { title: string }) => title,
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

vi.mock("next/link", () => ({
  default: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { default: AdminPhotosPage } = await import("./page");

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

function mockMembers(rows: { id: string; name: string | null; profilePhotoPath: string | null }[]) {
  mockSelect.mockReturnValue({
    from: () => ({
      where: () => ({
        orderBy: () => Promise.resolve(rows),
      }),
    }),
  });
}

describe("admin photos page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockMembers([]);
  });

  it("redirects finance-only admins away from Photos", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(AdminPhotosPage()).rejects.toThrow("REDIRECT:/admin/dashboard");
    expect(mockHasAdminRole).toHaveBeenCalledWith("membership");
    expect(mockRequireAdminContext).not.toHaveBeenCalled();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("gates entry with requireAdminContext after the membership check", async () => {
    await AdminPhotosPage();
    expect(mockHasAdminRole).toHaveBeenCalledWith("membership");
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    const gateOrder = mockHasAdminRole.mock.invocationCallOrder[0];
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(ctxOrder);
  });

  it("queries members only after requireAdminContext", async () => {
    await AdminPhotosPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const selectOrder = mockSelect.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(selectOrder);
  });

  it("renders the empty state when no photos exist", async () => {
    const tree = await AdminPhotosPage();
    expect(collectText(tree)).toContain("No member photos yet.");
  });
});
