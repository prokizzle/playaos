import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

// upsertCampYear is only called inside the server action; gate-level tests
// don't exercise it. Replace with a throwing proxy to surface accidental use.
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: vi.fn(() => {
    throw new Error("upsertCampYear should not run in gate tests");
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminTickets: vi.fn() },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// db is touched only past the active-year gate; throw on any read so
// gate-short-circuit tests catch accidental fall-through.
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

vi.mock("./ticket-status-select", () => ({
  TicketStatusSelect: () => null,
}));

const { default: AdminTicketsPage, TicketsContent } = await import("./page");

/** Walk JSX tree collecting all text content from string/number leaves. */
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

describe("admin tickets page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    // No active year so we don't trip the throwing db proxy.
    mockGetActiveYear.mockResolvedValueOnce(null);
    await AdminTicketsPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  // The active-year gate + data load moved into <TicketsContent> (rendered
  // inside the page's Suspense boundary); the page only resolves searchParams
  // and gates, so the year/empty-state assertions target the content component.
  it("calls requireAdminContext BEFORE getActiveYear (ordering)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    await AdminTicketsPage({ searchParams: Promise.resolve({}) });
    await TicketsContent({ orgId: "org-1", searchParams: {} });
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const yearOrder = mockGetActiveYear.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(yearOrder);
  });

  it("renders explicit no-active-year empty state when getActiveYear returns null (V3)", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    const tree = await TicketsContent({ orgId: "org-1", searchParams: {} });
    expect(collectText(tree)).toContain("No active camp year");
  });
});
