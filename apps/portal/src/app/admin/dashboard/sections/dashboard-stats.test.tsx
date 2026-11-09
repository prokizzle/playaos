import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  getCampSettingsMap: vi.fn(),
  scopedDues: vi.fn(),
  scopedCrew: vi.fn(),
  queries: [] as { table: string; wheres: unknown[] }[],
  results: [] as unknown[][],
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({ getCampSettingsMap: h.getCampSettingsMap }));
vi.mock("../dashboard-queries", () => ({ scopedDues: h.scopedDues, scopedCrew: h.scopedCrew }));
vi.mock("@/components/dashboard/dashboard-hub", () => ({
  DashboardHub: function DashboardHub() {
    return null;
  },
}));
vi.mock("@playa-os/db/client", () => {
  function select() {
    const result = h.results.shift() ?? [];
    const query = { table: "", wheres: [] as unknown[] };
    h.queries.push(query);
    const chain = {
      from: (table: unknown) => {
        query.table = String((table as Record<symbol, string>)[Symbol.for("drizzle:Name")] ?? "");
        return chain;
      },
      innerJoin: (_table: unknown, on: unknown) => {
        query.wheres.push(on);
        return chain;
      },
      where: (where: unknown) => {
        query.wheres.push(where);
        return chain;
      },
      orderBy: async () => result,
      // biome-ignore lint/suspicious/noThenProperty: the Drizzle builder is awaited directly.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
    };
    return chain;
  }
  return { dbAdmin: { select } };
});

const { DashboardStats } = await import("./dashboard-stats");

function compile(where: unknown) {
  const query = new PgDialect().sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

/** Every WHERE / ON a query against `table` sent, compiled. */
function predicatesFor(table: string) {
  return h.queries.filter((q) => q.table === table).flatMap((q) => q.wheres.map(compile));
}

type HubProps = { stats: Record<string, unknown> };

async function renderStats(scope: Parameters<typeof DashboardStats>[0]["scope"]) {
  const element = (await DashboardStats({ scope })) as { props: HubProps };
  return element.props.stats;
}

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A", timezone: "America/New_York" }, 2027);

describe("DashboardStats event scope (ADR-132)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 22:00 on 2026-08-24 in Los Angeles, 01:00 on 2026-08-25 in New York.
    vi.setSystemTime(new Date("2026-08-25T05:00:00Z"));
    h.queries.length = 0;
    h.results = [];
    h.requireOrgContext.mockReset().mockResolvedValue({ orgId: "org-1" });
    h.getCampSettingsMap.mockReset().mockResolvedValue({ timezone: "America/Los_Angeles" });
    h.scopedDues.mockReset().mockResolvedValue({ totalCollected: 1250.5, unpaidMembers: 4 });
    h.scopedCrew.mockReset().mockResolvedValue({ confirmedBuildWeek: 9, strikeCrewCount: 11, attending: 17 });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("counts only the selected event's rows when another event shares its year", async () => {
    await renderStats(EVENT_A);

    for (const table of ["applications", "shifts", "shelters"]) {
      const predicates = predicatesFor(table);
      expect(predicates.length).toBeGreaterThan(0);
      for (const { sql, params } of predicates) {
        expect(sql).toContain(`"${table}"."event_id" = $`);
        expect(sql).not.toContain(`"${table}"."year" =`);
        expect(params).toContain("event-a");
      }
    }
    // Important dates: the event's rows plus legacy rows whose year maps to it.
    const [dates] = predicatesFor("important_dates");
    expect(dates?.sql).toContain('"important_dates"."event_id" = $');
    expect(dates?.sql).toContain("legacy_camp_year_details");
    expect(dates?.params).toContain("event-a");
    expect(h.scopedDues).toHaveBeenCalledWith("org-1", EVENT_A);
    expect(h.scopedCrew).toHaveBeenCalledWith("org-1", EVENT_A);
  });

  it("labels the headcount as the event's attending participants and keeps the org-wide counts", async () => {
    h.results = [[{ count: 5 }], [{ count: 2 }], [{ count: 3 }], [{ count: 6 }]];

    const stats = await renderStats(EVENT_A);

    expect(stats.attending).toEqual({ count: 17, eventName: "Event A" });
    expect(stats.memberCount).toBe(5);
    expect(stats.adminCount).toBe(2);
    expect(stats.openInvites).toBe(3);
    expect(stats.pendingApplications).toBe(6);
    expect(stats.totalCollected).toBe(1250.5);
    expect(stats.unpaidMembers).toBe(4);
    expect(stats.confirmedBuildWeek).toBe(9);
    expect(stats.strikeCrewCount).toBe(11);
    // Members and admins are org-wide: no event or year narrows them.
    for (const { sql } of predicatesFor("profiles")) {
      expect(sql).not.toContain("event_id");
      expect(sql).not.toContain("year");
    }
  });

  it("dates upcoming shifts by the event's own time zone, not the server's UTC day", async () => {
    await renderStats(EVENT_A);

    const [shifts] = predicatesFor("shifts");
    expect(shifts?.params).toContain("2026-08-25");
  });

  it("keeps the annual path year-keyed, for unclaimed rows, with no attending figure", async () => {
    h.scopedCrew.mockResolvedValue({ confirmedBuildWeek: 1, strikeCrewCount: 2, attending: null });

    const stats = await renderStats({ kind: "annual", year: 2027 });

    for (const table of ["applications", "shifts", "shelters", "important_dates"]) {
      for (const { sql, params } of predicatesFor(table)) {
        expect(sql).toContain(`"${table}"."year" = $`);
        expect(sql).toContain(`"${table}"."event_id" is null`);
        expect(params).toContain(2027);
      }
    }
    // Camp-local today: still the 24th in Los Angeles.
    expect(predicatesFor("shifts")[0]?.params).toContain("2026-08-24");
    expect(stats.attending).toBeNull();
    expect(h.scopedDues).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2027 });
  });
});
