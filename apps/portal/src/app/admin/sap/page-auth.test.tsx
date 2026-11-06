import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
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

vi.mock("./actions", () => ({
  addDayAllocation: vi.fn(),
  createAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
  deleteDayAllocation: vi.fn(),
  updateAllocation: vi.fn(),
  updateAssignment: vi.fn(),
  updateDayAllocation: vi.fn(),
}));
vi.mock("./sap-arrival-grid", () => ({ SapArrivalGrid: () => null }));
vi.mock("./sap-assignment-form", () => ({ SapAssignmentForm: () => null }));
vi.mock("./sap-assignments-table", () => ({ SapAssignmentsTable: () => null }));
vi.mock("./sap-day-allocations", () => ({ SapDayAllocations: () => null }));

const { default: AdminSapPage } = await import("./page");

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

describe("admin sap page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue(null);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminSapPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    await AdminSapPage();
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders no-active-year empty state when getActiveYear returns null (§V.V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await AdminSapPage();
    expect(collectText(tree)).toContain("No active camp year");
  });
});
