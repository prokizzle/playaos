import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear, mockSelect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mockSelect } }));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

const { default: EmailHistoryPage } = await import("./page");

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

describe("admin email history page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue(null);
    mockSelect.mockImplementation(() => {
      throw new Error("db should not be touched in gate-only tests");
    });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await EmailHistoryPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    await EmailHistoryPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await EmailHistoryPage();
    expect(collectText(tree)).toContain("No active camp year");
  });
  it("shows pending preparation on mobile without counting its audience as sent", async () => {
    mockGetActiveYear.mockResolvedValue({ year: 2030 });
    const selections = [
      [{ id: "job", senderName: "Organizer", preparationStatus: "uncertain" }],
      [{ id: "job", subject: "Update", recipientCount: 42, sentAt: null }],
    ];
    mockSelect.mockImplementation(() => {
      const chain = { from: () => chain, leftJoin: () => chain, where: async () => selections.shift() ?? [] };
      return chain;
    });
    const view = render(await EmailHistoryPage());
    expect(screen.getByText("Total Sent").parentElement).toHaveTextContent("0");
    expect(screen.getAllByText("Needs confirmation")).toHaveLength(2);
    expect(screen.getAllByText("Needs confirmation")[0]).toHaveClass("lg:hidden");
    view.unmount();
  });
});
