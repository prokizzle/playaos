import type { ReactNode } from "react";

import { dailyHeadcount, kitchenAllergyAlerts, kitchenDailyNotes, menuItems } from "@playa-os/db/schema";
import { render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The kitchen page reads one scope (ADR-132). Event A shows only A's participants' allergies even
 * when event B runs the same year; the annual path binds the configured year, never the clock; a
 * year with several events asks the admin to choose before any read.
 */

const h = vi.hoisted(() => {
  const reads: Array<{ table: unknown; where: unknown }> = [];
  const rowsByTable = new Map<unknown, unknown[]>();
  const select = vi.fn(() => ({
    from: (table: unknown) => ({
      where: (where: unknown) => {
        reads.push({ table, where });
        const rows = rowsByTable.get(table) ?? [];
        return Object.assign(Promise.resolve(rows), { orderBy: async () => rows });
      },
    }),
  }));
  return {
    reads,
    rowsByTable,
    select,
    requireAdminContext: vi.fn(),
    hasAdminRole: vi.fn(),
    getScope: vi.fn(),
    requireFeature: vi.fn(),
    eventAlerts: vi.fn(),
    eventHeadcount: vi.fn(),
    ingredientSummary: vi.fn((_props: unknown) => null),
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    redirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT ${path}`);
    }),
  };
});

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: h.notFound,
  redirect: h.redirect,
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  ),
  PageHeader: ({ title, actions }: { title: ReactNode; actions?: ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
  StatCard: ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div data-testid={`stat-${label}`}>
      {value} {sub}
    </div>
  ),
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
vi.mock("@playa-os/db", () => ({
  getEventKitchenAllergyAlerts: h.eventAlerts,
  getEventDailyHeadcount: h.eventHeadcount,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("./daily-alerts", () => ({
  DailyAlerts: ({ alerts }: { alerts: Array<{ dietary_restrictions: string[] | null }> }) => (
    <div data-testid="alerts">{alerts.flatMap((a) => a.dietary_restrictions ?? []).join(",")}</div>
  ),
}));
vi.mock("./menu-builder", () => ({
  MenuBuilder: ({ scopeToken }: { scopeToken: string }) => <div data-testid="menu-builder">{scopeToken}</div>,
}));
vi.mock("./ingredient-summary", () => ({ IngredientSummary: h.ingredientSummary }));

const { default: KitchenPage } = await import("./page");

const dialect = new PgDialect();
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" });

function alert(date: string, restrictions: string[]) {
  return { date, dietaryRestrictions: restrictions, epipenCount: 0, totalWithRestrictions: restrictions.length };
}

function whereFor(table: unknown): { sql: string; params: unknown[] } {
  const read = h.reads.find((r) => r.table === table);
  if (!read) throw new Error("table was not read");
  return dialect.sqlToQuery(read.where as SQL);
}

describe("kitchen page event scope", () => {
  beforeEach(() => {
    h.reads.length = 0;
    h.rowsByTable.clear();
    for (const mock of [h.select, h.notFound, h.requireAdminContext, h.hasAdminRole, h.getScope, h.requireFeature]) {
      mock.mockClear();
    }
    h.eventAlerts.mockReset();
    h.eventHeadcount.mockReset();
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.hasAdminRole.mockResolvedValue(true);
    h.requireFeature.mockResolvedValue(undefined);
    h.getScope.mockResolvedValue(EVENT_A);
    // Events A and B share 2026; each projection answers only for its own event.
    h.eventAlerts.mockImplementation(async (_orgId: string, eventId: string) =>
      eventId === "event-a" ? [alert("2026-08-30", ["peanut"])] : [alert("2026-08-30", ["shellfish"])],
    );
    h.eventHeadcount.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("sizes ingredient quantities on the projected headcount, not only attendees with known dates", async () => {
    h.eventHeadcount.mockResolvedValue([
      {
        dateValue: "2026-08-25",
        totalPresent: 40,
        projectedPresent: 52,
        vegans: 0,
        vegetarians: 0,
        glutenFree: 0,
        dairyFree: 0,
        nutAllergies: 0,
      },
    ]);

    render(await KitchenPage());

    const props = h.ingredientSummary.mock.calls.at(-1)?.[0] as { headcounts: unknown[] };
    expect(props.headcounts).toEqual([{ date_value: "2026-08-25", total_present: 52 }]);
  });

  it("shows only event A's allergies when event B has participants the same year", async () => {
    render(await KitchenPage());

    expect(h.eventAlerts).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.eventAlerts).not.toHaveBeenCalledWith("org-1", "event-b");
    expect(h.eventHeadcount).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.reads.some((r) => r.table === kitchenAllergyAlerts)).toBe(false);
    expect(h.reads.some((r) => r.table === dailyHeadcount)).toBe(false);
    expect(screen.getByTestId("alerts").textContent).toBe("peanut");
    expect(screen.queryByText(/shellfish/)).toBeNull();
    expect(h.requireFeature).toHaveBeenCalledWith("KitchenManagement", "org-1", "event-a");
  });

  it("reads only event A's menu items and notes, and binds A's token into the menu builder", async () => {
    render(await KitchenPage());

    for (const table of [menuItems, kitchenDailyNotes]) {
      const { sql, params } = whereFor(table);
      expect(sql).toMatch(/"event_id" = \$/);
      expect(params).toContain("event-a");
      expect(params).toContain("org-1");
    }
    expect(screen.getByTestId("menu-builder").textContent).toBe("event-a");
    expect(screen.getByRole("link", { name: /AI Briefing/ }).getAttribute("href")).toBe(
      "/admin/kitchen/briefing?eventId=event-a",
    );
    expect(screen.getByTestId("stat-Menu Items").textContent).toContain("Meals planned for Main Burn");
  });

  it("uses the configured active year on the annual path even when the clock is in another year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    // The mock returns what the view's year filter would; the where below proves the filter.
    h.rowsByTable.set(kitchenAllergyAlerts, [{ ...alert("2026-08-30", ["peanut"]), orgId: "org-1", year: 2026 }]);

    render(await KitchenPage());

    for (const table of [menuItems, kitchenDailyNotes]) {
      const { sql, params } = whereFor(table);
      expect(sql).toMatch(/"event_id" is null/);
      expect(params).toContain(2026);
      expect(params).not.toContain(2031);
    }
    const alerts = whereFor(kitchenAllergyAlerts);
    expect(alerts.sql).toMatch(/"year" = \$\d+/);
    expect(alerts.params).toEqual(["org-1", 2026]);
    const headcount = whereFor(dailyHeadcount);
    expect(headcount.params).toEqual(expect.arrayContaining(["2026-01-01", "2026-12-31"]));
    expect(headcount.params.some((p) => String(p).startsWith("2031"))).toBe(false);
    expect(screen.getByTestId("alerts").textContent).toBe("peanut");
    expect(h.eventAlerts).not.toHaveBeenCalled();
    expect(h.eventHeadcount).not.toHaveBeenCalled();
    expect(screen.getByTestId("menu-builder").textContent).toBe("annual:2026");
    expect(screen.getByRole("link", { name: /AI Briefing/ }).getAttribute("href")).toBe("/admin/kitchen/briefing");
    expect(h.requireFeature).toHaveBeenCalledWith("KitchenManagement", "org-1", null);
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

    render(await KitchenPage());

    expect(screen.getByText("2026 has more than one event. Choose the event this page is for.")).toBeTruthy();
    expect(h.select).not.toHaveBeenCalled();
    expect(h.eventAlerts).not.toHaveBeenCalled();
    expect(h.eventHeadcount).not.toHaveBeenCalled();
  });

  it("answers an unknown ?eventId= with not found", async () => {
    h.getScope.mockResolvedValue({ kind: "event_not_found" });

    const page = await KitchenPage();
    // AdminScopeUnavailable calls notFound() while rendering; React reports the thrown error.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      render(page);
    } catch {
      // Expected: the not-found signal escapes the render.
    } finally {
      consoleError.mockRestore();
    }
    expect(h.notFound).toHaveBeenCalled();
    expect(h.select).not.toHaveBeenCalled();
  });

  it("sends an admin without the operations role away before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(KitchenPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.getScope).not.toHaveBeenCalled();
    expect(h.select).not.toHaveBeenCalled();
  });
});
