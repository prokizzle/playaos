import type { ReactNode } from "react";

import { dailyHeadcount, menuItems } from "@playa-os/db/schema";
import { render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The briefing preview reads the same data the scheduled email sends for an event (ADR-132,
 * runEventKitchenBriefing): that event's menu from the event's own local date, and its own
 * participants' headcount. The annual path binds the configured year, never the clock.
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
    eventHeadcount: vi.fn(),
    campSettings: vi.fn(),
    briefingSetting: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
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
vi.mock("@playa-os/db", () => ({ getEventDailyHeadcount: h.eventHeadcount }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({ getCampSettingsMap: h.campSettings }));
vi.mock("@playa-os/portal-data/settings/kitchen-briefing-settings", () => ({
  getKitchenBriefingSetting: h.briefingSetting,
}));
vi.mock("./actions", () => ({ updateKitchenBriefingSetting: vi.fn() }));
vi.mock("./schedule-form", () => ({ KitchenBriefingScheduleForm: () => null }));
vi.mock("./briefing-generator", () => ({
  BriefingGenerator: ({
    dates,
    headcountByDate,
  }: {
    dates: string[];
    headcountByDate: Record<string, { total_present: number | null }>;
  }) => (
    <div>
      <p data-testid="dates">{dates.join(",")}</p>
      <p data-testid="headcounts">
        {Object.entries(headcountByDate)
          .map(([date, row]) => `${date}=${row.total_present}`)
          .join(",")}
      </p>
    </div>
  ),
}));

const { default: KitchenBriefingPage } = await import("./page");
const { notFound } = await import("next/navigation");

const dialect = new PgDialect();
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn", timezone: "America/Los_Angeles" });

function headcount(dateValue: string, totalPresent: number) {
  return { dateValue, totalPresent, vegans: 0, vegetarians: 0, glutenFree: 0, dairyFree: 0, nutAllergies: 0 };
}

function whereFor(table: unknown): { sql: string; params: unknown[] } {
  const read = h.reads.find((r) => r.table === table);
  if (!read) throw new Error("table was not read");
  return dialect.sqlToQuery(read.where as SQL);
}

describe("kitchen briefing preview event scope", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 03:00 UTC on Aug 31 is still Aug 30 in Los Angeles.
    vi.setSystemTime(new Date("2026-08-31T03:00:00Z"));
    h.reads.length = 0;
    h.rowsByTable.clear();
    for (const mock of [h.select, h.requireAdminContext, h.hasAdminRole, h.getScope, h.requireFeature]) {
      mock.mockClear();
    }
    h.eventHeadcount.mockReset();
    h.campSettings.mockReset();
    h.briefingSetting.mockReset();
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.hasAdminRole.mockResolvedValue(true);
    h.requireFeature.mockResolvedValue(undefined);
    h.getScope.mockResolvedValue(EVENT_A);
    h.campSettings.mockResolvedValue({ timezone: "Pacific/Auckland" });
    h.briefingSetting.mockResolvedValue({ enabled: false, recipientEmail: null });
    // Event B shares the year; only A's participations may reach the preview.
    h.eventHeadcount.mockImplementation(async (_orgId: string, eventId: string) =>
      eventId === "event-a" ? [headcount("2026-08-30", 12)] : [headcount("2026-08-30", 99)],
    );
    h.rowsByTable.set(menuItems, [{ date: "2026-08-30", mealType: "dinner", name: "Chili", description: null }]);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("previews event A's menu from A's own local date and A's attendees only", async () => {
    render(await KitchenBriefingPage());

    const { sql, params } = whereFor(menuItems);
    expect(sql).toMatch(/"event_id" = \$/);
    expect(params).toContain("event-a");
    expect(params).toContain("org-1");
    expect(params).toContain("2026-08-30");
    expect(params).not.toContain("2026-08-31");
    expect(h.eventHeadcount).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.eventHeadcount).not.toHaveBeenCalledWith("org-1", "event-b");
    expect(h.reads.some((r) => r.table === dailyHeadcount)).toBe(false);
    expect(h.campSettings).not.toHaveBeenCalled();
    expect(screen.getByTestId("dates").textContent).toBe("2026-08-30");
    expect(screen.getByTestId("headcounts").textContent).toBe("2026-08-30=12");
    expect(h.requireFeature).toHaveBeenCalledWith("KitchenManagement", "org-1", "event-a");
  });

  it("uses the configured active year on the annual path even when the clock is in another year", async () => {
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.campSettings.mockResolvedValue({ timezone: "America/Los_Angeles" });

    render(await KitchenBriefingPage());

    const menu = whereFor(menuItems);
    expect(menu.sql).toMatch(/"event_id" is null/);
    expect(menu.params).toContain(2026);
    expect(menu.params).not.toContain(2031);
    const daily = whereFor(dailyHeadcount);
    expect(daily.params).toEqual(expect.arrayContaining(["2026-01-01", "2026-12-31"]));
    expect(daily.params.some((p) => String(p).startsWith("2031"))).toBe(false);
    // "Today" is clamped into 2026, so the upcoming-menu bound starts the scope year, not mid-2031.
    expect(menu.params).toContain("2026-01-01");
    expect(menu.params.some((p) => String(p).startsWith("2031"))).toBe(false);
    expect(h.eventHeadcount).not.toHaveBeenCalled();
    expect(h.requireFeature).toHaveBeenCalledWith("KitchenManagement", "org-1", null);
  });

  it("tells a super admin the schedule setting applies to every event", async () => {
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "super_admin" });

    render(await KitchenBriefingPage());

    expect(h.briefingSetting).toHaveBeenCalledWith("org-1");
    expect(screen.getByRole("region", { name: "Scheduled daily email" }).textContent).toContain(
      "applies to every event",
    );
  });

  it("hides the org-wide schedule setting from an admin who is not super admin", async () => {
    render(await KitchenBriefingPage());

    expect(h.briefingSetting).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Scheduled daily email" })).toBeNull();
  });

  it("keeps today's date on the annual path when the clock is in the scope year", async () => {
    vi.setSystemTime(new Date("2026-07-15T19:00:00Z"));
    h.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.campSettings.mockResolvedValue({ timezone: "America/Los_Angeles" });

    render(await KitchenBriefingPage());

    expect(whereFor(menuItems).params).toContain("2026-07-15");
  });

  it("sends an admin without the operations role away before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(KitchenBriefingPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.getScope).not.toHaveBeenCalled();
    expect(h.select).not.toHaveBeenCalled();
  });

  it("answers an unknown ?eventId= with not found and reads nothing", async () => {
    h.getScope.mockResolvedValue({ kind: "event_not_found" });

    const page = await KitchenBriefingPage();
    // AdminScopeUnavailable calls notFound() while rendering; React reports the thrown error.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      render(page);
    } catch {
      // Expected: the not-found signal escapes the render.
    } finally {
      consoleError.mockRestore();
    }
    expect(notFound).toHaveBeenCalled();
    expect(h.select).not.toHaveBeenCalled();
  });

  it("falls back to the default timezone for an event that has none", async () => {
    h.getScope.mockResolvedValue(eventScopeFixture({ id: "event-a", name: "Main Burn", timezone: null }));

    render(await KitchenBriefingPage());

    // 03:00 UTC on Aug 31 is Aug 30 in the default camp timezone (America/Los_Angeles).
    expect(whereFor(menuItems).params).toContain("2026-08-30");
    expect(h.campSettings).not.toHaveBeenCalled();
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

    render(await KitchenBriefingPage());

    expect(screen.getByText("2026 has more than one event. Choose the event this page is for.")).toBeTruthy();
    expect(h.select).not.toHaveBeenCalled();
    expect(h.eventHeadcount).not.toHaveBeenCalled();
  });
});
