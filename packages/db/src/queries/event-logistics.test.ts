import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Records every Drizzle select: its source table and each join/where condition. A query resolves
 * to the fixture rows registered for its table and for whichever event id its conditions name,
 * so a query that forgot its event filter reads no event's rows and the assertions catch it.
 */
const recorder = vi.hoisted(() => {
  type Recorded = { table: unknown; conditions: SQL[] };
  const queries: Recorded[] = [];
  const fixtures = new Map<unknown, Map<string, unknown[]>>();
  let render: (conditions: SQL[]) => unknown[] = () => [];

  const rowsFor = (query: Recorded) => {
    const byEvent = fixtures.get(query.table);
    if (!byEvent) return [];
    const params = render(query.conditions);
    for (const [eventId, rows] of byEvent) if (params.includes(eventId)) return rows;
    return byEvent.get("*") ?? [];
  };

  const select = () => {
    const recorded: Recorded = { table: undefined, conditions: [] };
    queries.push(recorded);
    const chain: Record<string, unknown> = {};
    const keep = (condition?: SQL) => {
      if (condition) recorded.conditions.push(condition);
      return chain;
    };
    Object.assign(chain, {
      from: (table: unknown) => {
        recorded.table = table;
        return chain;
      },
      leftJoin: (_table: unknown, condition: SQL) => keep(condition),
      innerJoin: (_table: unknown, condition: SQL) => keep(condition),
      where: (condition: SQL) => keep(condition),
      orderBy: () => chain,
      limit: () => chain,
      offset: () => chain,
      // biome-ignore lint/suspicious/noThenProperty: the chain stands in for an awaitable Drizzle query.
      then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
        Promise.resolve(rowsFor(recorded)).then(resolve, reject),
    });
    return chain;
  };

  return {
    queries,
    select,
    setRenderer: (fn: (conditions: SQL[]) => unknown[]) => {
      render = fn;
    },
    setRows: (table: unknown, eventId: string, rows: unknown[]) => {
      const byEvent = fixtures.get(table) ?? new Map<string, unknown[]>();
      byEvent.set(eventId, rows);
      fixtures.set(table, byEvent);
    },
    reset: () => {
      queries.splice(0);
      fixtures.clear();
    },
  };
});

vi.mock("../client", () => ({ dbAdmin: { select: recorder.select } }));

import {
  applications,
  campParticipationDetails,
  eventBuildWeekHeadcount,
  eventDailyHeadcount,
  eventDuesSummary,
  eventMemberDuesStatus,
  eventParticipationSummary,
  eventParticipations,
  eventSapSummary,
  eventStrikeCrewHeadcount,
  importantDates,
  menuItems,
  profiles,
  sapDayAllocations,
  shelters,
} from "../schema/schema";
import {
  getEventBuildStrikeReport,
  getEventDashboardMetrics,
  getEventExportPreviewCounts,
  getEventLogisticsSummary,
  listEventUnsureDateMembers,
} from "./event-logistics";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const MAIN = "22222222-2222-4222-8222-222222222222";
const REGIONAL = "33333333-3333-4333-8333-333333333333";
const dialect = new PgDialect();
const paramsOf = (conditions: SQL[]) => conditions.flatMap((condition) => dialect.sqlToQuery(condition).params);
const sqlOf = (conditions: SQL[]) => conditions.map((condition) => dialect.sqlToQuery(condition).sql).join(" ");

/** Queries that read event-keyed data must name both the organization and the event. */
function expectEventScoped(tables: unknown[], eventId: string) {
  for (const table of tables) {
    const matching = recorder.queries.filter((query) => query.table === table);
    expect(matching.length, "expected a query against the table").toBeGreaterThan(0);
    for (const query of matching) {
      const params = paramsOf(query.conditions);
      expect(params).toContain(ORG_ID);
      expect(params).toContain(eventId);
      expect(sqlOf(query.conditions)).not.toMatch(/"year" =/);
    }
  }
}

beforeEach(() => {
  recorder.reset();
  recorder.setRenderer(paramsOf);
});

describe("getEventLogisticsSummary", () => {
  beforeEach(() => {
    for (const [eventId, buildWindow, peak, allocated] of [
      [MAIN, 10, 40, 12],
      [REGIONAL, 2, 9, 3],
    ] as const) {
      recorder.setRows(eventBuildWeekHeadcount, eventId, [
        { buildWindowCount: buildWindow, confirmedBuildCrew: buildWindow / 2, hasBuildArrival: 1 },
      ]);
      recorder.setRows(eventStrikeCrewHeadcount, eventId, [{ strikeCrewCount: buildWindow / 2 - 1 }]);
      recorder.setRows(eventDailyHeadcount, eventId, [{ totalPresent: peak - 1 }, { totalPresent: peak }]);
      recorder.setRows(eventSapSummary, eventId, [{ totalAllocated: allocated, assignedCount: 2 }]);
      recorder.setRows(sapDayAllocations, eventId, [{ dayCount: 0, totalSlots: 0 }]);
      recorder.setRows(eventParticipations, eventId, [{ unsureDate: 1, ticketGap: 2, vehiclePassGap: 3 }]);
    }
  });

  it("reads only the selected event's projections and keeps two same-year events apart", async () => {
    const main = await getEventLogisticsSummary(ORG_ID, MAIN, 2027);
    expectEventScoped(
      [
        eventBuildWeekHeadcount,
        eventStrikeCrewHeadcount,
        eventDailyHeadcount,
        eventSapSummary,
        sapDayAllocations,
        eventParticipations,
      ],
      MAIN,
    );
    recorder.queries.splice(0);
    const regional = await getEventLogisticsSummary(ORG_ID, REGIONAL, 2027);

    expect(main).toEqual({
      year: 2027,
      buildWeekCount: 10,
      confirmedBuildWeek: 5,
      strikeCrewCount: 4,
      sapAllocated: 12,
      sapAssigned: 2,
      sapRemaining: 10,
      peakAttendance: 40,
      unsureDateCount: 1,
      ticketGapCount: 2,
      vehiclePassGapCount: 3,
    });
    expect(regional).toMatchObject({ peakAttendance: 9, sapAllocated: 3, buildWeekCount: 2 });
  });

  it("prefers per-day SAP slots when the event has day allocations", async () => {
    recorder.setRows(sapDayAllocations, MAIN, [{ dayCount: 3, totalSlots: 30 }]);
    expect(await getEventLogisticsSummary(ORG_ID, MAIN, 2027)).toMatchObject({ sapAllocated: 30, sapRemaining: 28 });
  });

  it("counts gaps only for confirmed, attending participants", async () => {
    await getEventLogisticsSummary(ORG_ID, MAIN, 2027);
    const gapQuery = recorder.queries.find((query) => query.table === eventParticipations);
    const params = paramsOf(gapQuery?.conditions ?? []);
    expect(params).toEqual(expect.arrayContaining(["confirmed", "attending"]));
  });
});

describe("listEventUnsureDateMembers", () => {
  it("filters attending participants of the selected event with a missing date", async () => {
    recorder.setRows(eventParticipations, MAIN, [{ id: "p1", orgId: ORG_ID, userId: "u1" }]);
    const rows = await listEventUnsureDateMembers(ORG_ID, MAIN, { limit: 5, offset: 0 });
    expect(rows).toEqual([{ id: "p1", orgId: ORG_ID, userId: "u1" }]);
    expectEventScoped([eventParticipations], MAIN);
    const [query] = recorder.queries;
    expect(sqlOf(query?.conditions ?? [])).toMatch(/"arrival_date" is null or .*"departure_date" is null/);
  });
});

describe("getEventDashboardMetrics", () => {
  it("scopes event figures to the event and keeps org-wide headcounts org-wide", async () => {
    recorder.setRows(profiles, "*", [{ count: 3 }]);
    recorder.setRows(applications, MAIN, [{ count: 4 }]);
    recorder.setRows(eventDuesSummary, MAIN, [{ totalCollected: "100.50" }, { totalCollected: "20" }]);
    recorder.setRows(shelters, MAIN, [{ count: 5 }]);
    recorder.setRows(eventParticipationSummary, MAIN, [{ confirmedBuildCrew: 6, confirmedStrikeCrew: 7 }]);
    recorder.setRows(importantDates, MAIN, [
      { title: "Past", date: "2027-01-01", endDate: null },
      { title: "Gate opens", date: "2027-08-29", endDate: null },
    ]);

    const metrics = await getEventDashboardMetrics(ORG_ID, MAIN, 2027, "2027-06-01");

    expect(metrics).toMatchObject({
      year: 2027,
      asOf: "2027-06-01",
      memberCount: 3,
      adminCount: 3,
      totalHeadcount: 6,
      pendingApplications: 4,
      totalCollected: 120.5,
      confirmedBuildWeek: 6,
      strikeCrewCount: 7,
      nextUpCount: 1,
      nextUpTitle: "Gate opens",
    });
    expectEventScoped([applications, eventDuesSummary, eventParticipationSummary, importantDates], MAIN);
    for (const query of recorder.queries.filter((q) => q.table === profiles)) {
      expect(paramsOf(query.conditions)).not.toContain(MAIN);
    }
  });

  it("counts only confirmed participations as unpaid members", async () => {
    recorder.setRows(eventMemberDuesStatus, MAIN, [{ count: 2 }]);

    const metrics = await getEventDashboardMetrics(ORG_ID, MAIN, 2027, "2027-06-01");

    expect(metrics.unpaidMembers).toBe(2);
    expectEventScoped([eventMemberDuesStatus], MAIN);
    const unpaidQuery = recorder.queries.find((query) => query.table === eventMemberDuesStatus);
    expect(paramsOf(unpaidQuery?.conditions ?? [])).toContain("confirmed");
    expect(sqlOf(unpaidQuery?.conditions ?? [])).toContain(`"${eventMemberDuesStatus.participationStatus.name}"`);
  });
});

describe("getEventBuildStrikeReport", () => {
  it("joins crew flags and application answers within the selected event", async () => {
    recorder.setRows(eventParticipations, MAIN, [
      {
        userId: "u1",
        isBuildWeek: true,
        isStrike: false,
        buildArrivalDate: "2027-08-20",
        departureDate: "2027-09-08",
        name: "Ada",
        email: "ada@example.com",
      },
    ]);
    recorder.setRows(applications, MAIN, [
      { userId: "u1", buildArrival: "Aug 20", buildSkills: "Welding", strikeDeparture: null, strikeHelp: null },
    ]);

    const rows = await getEventBuildStrikeReport(ORG_ID, MAIN);

    expect(rows).toEqual([
      expect.objectContaining({ userId: "u1", appBuildArrival: "Aug 20", appBuildSkills: "Welding" }),
    ]);
    expectEventScoped([eventParticipations, applications], MAIN);
    expect(sqlOf(recorder.queries[0]?.conditions ?? [])).toContain(`"${campParticipationDetails.eventId.name}"`);
    expect(paramsOf(recorder.queries[0]?.conditions ?? [])).toContain("confirmed");
  });

  it("skips the application read when nobody flagged build or strike", async () => {
    expect(await getEventBuildStrikeReport(ORG_ID, REGIONAL)).toEqual([]);
    expect(recorder.queries.some((query) => query.table === applications)).toBe(false);
  });
});

describe("getEventExportPreviewCounts", () => {
  it("counts the event's participations, menu items and shelters", async () => {
    recorder.setRows(eventParticipations, MAIN, [{ count: 8 }]);
    recorder.setRows(menuItems, MAIN, [{ count: 2 }]);
    recorder.setRows(shelters, MAIN, [{ count: 1 }]);
    expect(await getEventExportPreviewCounts(ORG_ID, MAIN)).toEqual({ memberCount: 8, menuCount: 2, shelterCount: 1 });
    expectEventScoped([eventParticipations, menuItems, shelters], MAIN);
  });

  it("counts only member-visible participations, as the event export does", async () => {
    await getEventExportPreviewCounts(ORG_ID, MAIN);
    const [participationQuery] = recorder.queries.filter((query) => query.table === eventParticipations);
    const params = paramsOf(participationQuery?.conditions ?? []);
    expect(params).toEqual(expect.arrayContaining(["pending", "confirmed", "waitlisted"]));
    expect(params).not.toContain("declined");
    expect(params).not.toContain("cancelled");
  });
});
