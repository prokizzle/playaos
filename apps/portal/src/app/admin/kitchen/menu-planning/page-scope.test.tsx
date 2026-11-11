import type { ReactNode } from "react";

import { dailyHeadcount, importantDates, kitchenDailyNotes, menuItems } from "@playa-os/db/schema";
import { render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Menu planning reads one scope (ADR-132): event A's menu, notes, event dates and attendees, or on
 * the annual path the configured year's event-less rows. The clock never picks the year, and a
 * caller without the operations role never reaches the scope.
 */

const h = vi.hoisted(() => {
  const reads: Array<{ table: unknown; where: unknown }> = [];
  const select = vi.fn(() => ({
    from: (table: unknown) => ({
      where: (where: unknown) => {
        reads.push({ table, where });
        return Object.assign(Promise.resolve([]), { orderBy: async () => [] });
      },
    }),
  }));
  return {
    reads,
    select,
    requireAdminContext: vi.fn(),
    hasAdminRole: vi.fn(),
    getScope: vi.fn(),
    requireFeature: vi.fn(),
    eventHeadcount: vi.fn(),
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    redirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT ${path}`);
    }),
  };
});

vi.mock("next/navigation", () => ({ notFound: h.notFound, redirect: h.redirect }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  ),
  PageHeader: ({ title }: { title: ReactNode }) => <h1>{title}</h1>,
}));
vi.mock("@/components/member-event-picker", () => ({ MemberEventPicker: () => null }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.requireAdminContext,
  requireOrgContext: h.requireAdminContext,
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.getScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  getEventDailyHeadcount: h.eventHeadcount,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("./menu-planning-client", () => ({
  MenuPlanningClient: ({ scopeToken }: { scopeToken: string }) => <div data-testid="client">{scopeToken}</div>,
}));

const { default: MenuPlanningPage } = await import("./page");

const dialect = new PgDialect();
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" });
const SCOPED_TABLES = [menuItems, kitchenDailyNotes, importantDates] as const;

function whereFor(table: unknown): { sql: string; params: unknown[] } {
  const read = h.reads.find((r) => r.table === table);
  if (!read) throw new Error("table was not read");
  return dialect.sqlToQuery(read.where as SQL);
}

describe("menu planning page event scope", () => {
  beforeEach(() => {
    h.reads.length = 0;
    for (const mock of [h.select, h.notFound, h.requireAdminContext, h.hasAdminRole, h.getScope, h.requireFeature]) {
      mock.mockClear();
    }
    h.eventHeadcount.mockReset();
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.hasAdminRole.mockResolvedValue(true);
    h.requireFeature.mockResolvedValue(undefined);
    h.getScope.mockResolvedValue(EVENT_A);
    h.eventHeadcount.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("reads event A's menu, notes, event dates and attendees only", async () => {
    render(await MenuPlanningPage());

    for (const table of SCOPED_TABLES) {
      const { sql, params } = whereFor(table);
      expect(sql).toMatch(/"event_id" = \$/);
      expect(params).toContain("event-a");
      expect(params).toContain("org-1");
    }
    expect(h.eventHeadcount).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.reads.some((r) => r.table === dailyHeadcount)).toBe(false);
    expect(screen.getByTestId("client").textContent).toBe("event-a");
    expect(h.requireFeature).toHaveBeenCalledWith("KitchenManagement", "org-1", "event-a");
  });

  it("keeps a legacy event-less date only through this event's camp-year provenance", async () => {
    render(await MenuPlanningPage());

    const { sql, params } = whereFor(importantDates);
    // event_id = A, or no event and A's legacy_camp_year_details maps the row's year.
    expect(sql).toMatch(/"important_dates"\."event_id" is null and exists/i);
    expect(sql).toMatch(
      /from "legacy_camp_year_details" lcy\s+where lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "important_dates"\."year"/i,
    );
    expect(params.filter((p) => p === "event-a")).toHaveLength(2);
    expect(params).toContain("org-1");
  });

  it("binds a same-year event's own id, so it cannot see another event's legacy dates", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-b", name: "Regional" }));

    render(await MenuPlanningPage());

    const { params } = whereFor(importantDates);
    expect(params).toContain("event-b");
    expect(params).not.toContain("event-a");
  });

  it("binds the configured year on the annual path even when the clock is in another year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await MenuPlanningPage());

    for (const table of SCOPED_TABLES) {
      const { sql, params } = whereFor(table);
      expect(sql).toMatch(/"event_id" is null/);
      expect(params).toContain(2026);
      expect(params).not.toContain(2031);
    }
    const daily = whereFor(dailyHeadcount);
    expect(daily.params).toEqual(expect.arrayContaining(["2026-01-01", "2026-12-31"]));
    expect(daily.params.some((p) => String(p).startsWith("2031"))).toBe(false);
    expect(h.eventHeadcount).not.toHaveBeenCalled();
    expect(screen.getByTestId("client").textContent).toBe("annual:2026");
  });

  it("asks the admin to choose an event when the year has several, and reads nothing", async () => {
    h.getScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [
        { id: "event-a", name: "Main Burn", slug: "event-a", startDate: null, endDate: null },
        { id: "event-b", name: "Regional", slug: "event-b", startDate: null, endDate: null },
      ],
    });

    render(await MenuPlanningPage());

    expect(screen.getByText("2026 has more than one event. Choose the event this page is for.")).toBeTruthy();
    expect(h.select).not.toHaveBeenCalled();
    expect(h.eventHeadcount).not.toHaveBeenCalled();
  });

  it("sends an admin without the operations role away before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(MenuPlanningPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.getScope).not.toHaveBeenCalled();
    expect(h.select).not.toHaveBeenCalled();
  });
});
