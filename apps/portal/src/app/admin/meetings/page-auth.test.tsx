import type { ReactNode } from "react";
import { isValidElement, Suspense } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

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

vi.mock("./meeting-card", () => ({ MeetingCard: () => null }));
vi.mock("./meeting-form", () => ({ MeetingForm: () => null }));
vi.mock("./meetings-dashboard", () => ({
  MeetingsDashboard: () => null,
  MeetingsDashboardFallback: () => null,
}));

const { default: AdminMeetingsPage } = await import("./page");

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

function elementTypeNames(node: unknown): string[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elementTypeNames);
  const el = node as { type?: { name?: string } | string; props?: { children?: unknown } };
  const name = typeof el.type === "function" ? el.type.name : typeof el.type === "string" ? el.type : "";
  return [name, ...elementTypeNames(el.props?.children)].filter(Boolean);
}

function hasElementType(node: unknown, type: unknown): boolean {
  if (node == null) return false;
  if (Array.isArray(node)) return node.some((child) => hasElementType(child, type));
  if (isValidElement(node)) {
    if (node.type === type) return true;
    return hasElementType((node.props as { children?: unknown }).children, type);
  }
  return false;
}

describe("admin meetings page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue(null);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminMeetingsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    await AdminMeetingsPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await AdminMeetingsPage();
    expect(collectText(tree)).toContain("No active camp year");
  });

  it("renders Create Meeting without waiting on the dashboard when a year is active", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: 2026 });
    const tree = await AdminMeetingsPage();
    const types = elementTypeNames(tree);
    expect(types).toContain("MeetingForm");
    expect(hasElementType(tree, Suspense)).toBe(true);
    expect(types).toContain("MeetingsDashboard");
    expect(collectText(tree)).toMatch(/Meetings\s+2026/);
    expect(collectText(tree)).not.toContain("No active camp year");
  });
});
