import type { ReactElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  getPlanningYear: vi.fn(),
  getYearEventScope: vi.fn(),
  feeTierScope: vi.fn(),
  pricingWindowScope: vi.fn(),
  tiers: vi.fn(),
  windows: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ redirect: m.redirect, notFound: m.notFound }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => <a href={href}>{children as never}</a>,
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.requireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: m.hasAdminRole }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getPlanningYear: m.getPlanningYear }));
vi.mock("@playa-os/portal-data/settings/camp-year-import-intent", () => ({
  unverifiedImportedYears: vi.fn().mockResolvedValue([]),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { feeTiers: { findMany: m.tiers }, pricingWindows: { findMany: m.windows } } },
}));
vi.mock("@/lib/request-event-scope", () => ({ getYearEventScope: m.getYearEventScope }));
vi.mock("../../settings/fees/fee-scope", () => ({
  feeTierScope: m.feeTierScope,
  pricingWindowScope: m.pricingWindowScope,
}));
vi.mock("../actions", () => ({ activateYear: vi.fn() }));
vi.mock("../components/activate-year-button", () => ({
  ActivateYearButton: () => <button type="button">activate</button>,
}));

const { default: YearSetupPage } = await import("./page");

const PLANNING_EVENT = { id: "ev-2028", name: "BM 2028" };

async function render(): Promise<string> {
  return renderToStaticMarkup((await YearSetupPage()) as ReactElement);
}

beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockClear();
  m.hasAdminRole.mockResolvedValue(true);
  m.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
  m.getPlanningYear.mockResolvedValue({ year: 2028, rolledFromYear: 2027 });
  m.feeTierScope.mockReturnValue(undefined);
  m.pricingWindowScope.mockReturnValue(undefined);
  m.tiers.mockResolvedValue([]);
  m.windows.mockResolvedValue([]);
});

describe("year setup page scope (playa-0i3qp.11.2.65)", () => {
  it("counts the planning event's tiers and links the fees page to that event", async () => {
    const scope = { kind: "event", year: 2028, event: PLANNING_EVENT };
    m.getYearEventScope.mockResolvedValue(scope);
    m.tiers.mockResolvedValue([{ id: "t-1", displayName: "Standard", amount: "300", isActive: true }]);

    const html = await render();

    expect(m.getYearEventScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "manage", 2028);
    expect(m.feeTierScope).toHaveBeenCalledWith(scope);
    expect(m.pricingWindowScope).toHaveBeenCalledWith(scope);
    expect(html).toContain("Standard");
    expect(html).toContain('href="/admin/settings/fees?eventId=ev-2028"');
    expect(html).toContain("activate");
  });

  it("reminds about missing fee tiers without blocking activation", async () => {
    m.getYearEventScope.mockResolvedValue({ kind: "event", year: 2028, event: PLANNING_EVENT });

    const html = await render();

    expect(html).toContain("No fee tiers configured for 2028.");
    expect(html).toContain("activate</button>");
  });

  it("reads the annual rows when the planning year has no event, with no fees link", async () => {
    const scope = { kind: "annual", year: 2028 };
    m.getYearEventScope.mockResolvedValue(scope);

    const html = await render();

    expect(m.feeTierScope).toHaveBeenCalledWith(scope);
    expect(html).not.toContain("/admin/settings/fees");
    expect(html).toContain("Making 2028 active creates its event");
  });

  it("reads no tiers when the actor cannot use the planning year's event", async () => {
    m.getYearEventScope.mockResolvedValue({ kind: "event_required", year: 2028, candidates: [] });

    const html = await render();

    expect(html).toContain("You do not have access to the 2028 event");
    expect(m.tiers).not.toHaveBeenCalled();
    expect(m.windows).not.toHaveBeenCalled();
  });

  it("reports an unresolved year-event link and reads no tiers (playa-0i3qp.11.2.65)", async () => {
    m.getYearEventScope.mockResolvedValue({
      kind: "year_event_unresolved",
      year: 2028,
      blocker: "camp_year_event_mapped_to_other_year",
    });

    const html = await render();

    expect(html).toContain("2028 is not linked to one event yet: its event belongs to another camp year.");
    expect(html).not.toContain("activate");
    expect(m.tiers).not.toHaveBeenCalled();
  });
});
