import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testDb = vi.hoisted(() => {
  const state: { rows: unknown[] } = { rows: [] };
  const mockWhere = vi.fn();
  const mockOrderBy = vi.fn();
  const mockLimit = vi.fn();
  const mockInnerJoin = vi.fn();
  const query: Record<string, unknown> = {};
  Object.assign(query, {
    from: () => query,
    innerJoin: (...args: unknown[]) => {
      mockInnerJoin(...args);
      return query;
    },
    where: (...args: unknown[]) => {
      mockWhere(...args);
      return query;
    },
    orderBy: (...args: unknown[]) => {
      mockOrderBy(...args);
      // Awaitable directly, or narrowed further with .limit().
      return Object.assign(Promise.resolve(state.rows), { limit: query.limit });
    },
    limit: (...args: unknown[]) => {
      mockLimit(...args);
      return Promise.resolve(state.rows);
    },
  });
  return { state, mockWhere, mockOrderBy, mockLimit, mockInnerJoin, query };
});

vi.mock("../client", () => ({ dbAdmin: { select: () => testDb.query } }));

import {
  eventMatchesYear,
  getEventById,
  listEventParticipations,
  listEvents,
  listMemberEvents,
  resolveLegacyCampYearEvent,
  resolveYearOnlyEvent,
} from "./events";

describe("canonical event queries", () => {
  const whereQuery = () => {
    const condition = testDb.mockWhere.mock.calls.at(-1)?.[0] as SQL | undefined;
    if (!condition) throw new Error("Expected query where condition");
    return new PgDialect().sqlToQuery(condition);
  };

  beforeEach(() => {
    testDb.state.rows = [];
    testDb.mockWhere.mockClear();
    testDb.mockOrderBy.mockClear();
    testDb.mockLimit.mockClear();
    testDb.mockInnerJoin.mockClear();
  });

  it("lists events through an org-scoped ordered query", async () => {
    const events = [{ id: "event-1", orgId: "org-1" }];
    testDb.state.rows = events;

    await expect(listEvents("org-1")).resolves.toBe(events);
    expect(testDb.mockWhere).toHaveBeenCalledOnce();
    expect(whereQuery()).toMatchObject({ sql: '"events"."org_id" = $1', params: ["org-1"] });
    expect(testDb.mockOrderBy).toHaveBeenCalledOnce();
  });

  it("requires both tenant and event identity for a single-event lookup", async () => {
    const event = { id: "event-1", orgId: "org-1" };
    testDb.state.rows = [event];

    await expect(getEventById("org-1", "event-1")).resolves.toBe(event);
    expect(testDb.mockWhere).toHaveBeenCalledOnce();
    expect(whereQuery()).toMatchObject({
      sql: expect.stringMatching(/"events"\."org_id" = \$1.*"events"\."id" = \$2/),
      params: ["org-1", "event-1"],
    });
    expect(testDb.mockLimit).toHaveBeenCalledWith(1);
  });

  it("lists participation for one canonical event and applies requested states", async () => {
    testDb.state.rows = [{ id: "participation-1", eventId: "event-1" }];

    await expect(listEventParticipations("org-1", "event-1", { status: ["confirmed"] })).resolves.toEqual(
      testDb.state.rows,
    );
    expect(testDb.mockWhere).toHaveBeenCalledOnce();
    expect(whereQuery()).toMatchObject({
      sql: expect.stringMatching(
        /"event_participations"\."org_id" = \$1.*"event_participations"\."event_id" = \$2.*"event_participations"\."status" in/,
      ),
      params: ["org-1", "event-1", "confirmed"],
    });
    expect(testDb.mockOrderBy).toHaveBeenCalledOnce();
  });

  it("lists only published events with participation for the same org and profile", async () => {
    const memberEvents = [{ id: "event-1", name: "Burning Man" }];
    testDb.state.rows = memberEvents;

    await expect(listMemberEvents("org-1", "profile-1")).resolves.toBe(memberEvents);
    expect(testDb.mockInnerJoin).toHaveBeenCalledOnce();
    const join = new PgDialect().sqlToQuery(testDb.mockInnerJoin.mock.calls[0]?.[1] as SQL);
    expect(join.sql).toMatch(/"event_participations"\."org_id" = "events"\."org_id"/);
    expect(join.sql).toMatch(/"event_participations"\."event_id" = "events"\."id"/);
    expect(join.sql).toMatch(/"event_participations"\."profile_id" = \$\d/);
    expect(join.params).toContain("org-1");
    expect(join.params).toContain("profile-1");
    expect(join.sql).toMatch(/"event_participations"\."status" in \(/);
    for (const status of ["pending", "confirmed", "waitlisted", "legacy_unknown"])
      expect(join.params).toContain(status);
    for (const status of ["declined", "cancelled"]) expect(join.params).not.toContain(status);
    expect(whereQuery().sql).toContain('"events"."status" = $2');
    expect(whereQuery().params).toEqual(["org-1", "published"]);
    expect(testDb.mockOrderBy).toHaveBeenCalledOnce();
  });

  it("resolves a legacy year only through its explicit main-event provenance", async () => {
    testDb.state.rows = [{ id: "event-1", orgId: "org-1", name: "Burning Man", slug: "burning-man", sourceYear: 2026 }];

    await expect(resolveLegacyCampYearEvent("org-1", 2026)).resolves.toEqual({
      status: "matched",
      event: testDb.state.rows[0],
    });
    expect(testDb.mockInnerJoin).toHaveBeenCalledOnce();
    expect(testDb.mockWhere).toHaveBeenCalledOnce();
    expect(testDb.mockLimit).toHaveBeenCalledWith(2);
  });

  it("reports missing or ambiguous legacy-year provenance instead of guessing", async () => {
    await expect(resolveLegacyCampYearEvent("org-1", 2026)).resolves.toEqual({ status: "missing" });

    testDb.state.rows = [
      { id: "event-1", orgId: "org-1", name: "Burning Man", slug: "burning-man", sourceYear: 2026 },
      { id: "event-2", orgId: "org-1", name: "Old camp event", slug: "old", sourceYear: 2026 },
    ];
    await expect(resolveLegacyCampYearEvent("org-1", 2026)).resolves.toEqual({ status: "ambiguous" });
  });

  it("finds year candidates by legacy provenance or start date within the org", async () => {
    await expect(resolveYearOnlyEvent("org-1", 2027)).resolves.toEqual({ status: "missing" });

    const where = whereQuery();
    expect(where.sql).toMatch(/"events"\."org_id" = \$1/);
    expect(where.sql).toMatch(/"events"\."start_date" >= \$\d+ and "events"\."start_date" <= \$\d+/);
    expect(where.sql).toMatch(/EXISTS \(SELECT 1 FROM "legacy_camp_year_details"/);
    expect(where.sql).toMatch(/"legacy_camp_year_details"\."event_id" = "events"\."id"/);
    expect(where.params).toEqual(["org-1", "2027-01-01", "2027-12-31", 2027]);
    // No limit: the ambiguous result must list every candidate (ADR-132).
    expect(testDb.mockLimit).not.toHaveBeenCalled();
  });

  it("returns every candidate when more than 25 events share a year", async () => {
    const candidates = Array.from({ length: 30 }, (_, i) => ({
      id: `event-${i}`,
      name: `Event ${i}`,
      slug: `event-${i}`,
      status: "published",
      startDate: "2027-08-29",
      endDate: null,
    }));
    testDb.state.rows = candidates;

    await expect(resolveYearOnlyEvent("org-1", 2027)).resolves.toEqual({ status: "ambiguous", candidates });
    expect(testDb.mockLimit).not.toHaveBeenCalled();
  });

  it("matches one candidate and reports every candidate when the year is ambiguous", async () => {
    const main = {
      id: "event-1",
      name: "Main",
      slug: "main",
      status: "published",
      startDate: "2027-08-29",
      endDate: null,
    };
    const regional = { ...main, id: "event-2", slug: "regional", startDate: "2027-05-01" };

    testDb.state.rows = [main];
    await expect(resolveYearOnlyEvent("org-1", 2027)).resolves.toEqual({ status: "matched", event: main });

    testDb.state.rows = [regional, main];
    await expect(resolveYearOnlyEvent("org-1", 2027)).resolves.toEqual({
      status: "ambiguous",
      candidates: [regional, main],
    });
  });

  it("rejects non-integer and out-of-range years before querying", async () => {
    await expect(resolveYearOnlyEvent("org-1", Number.NaN)).rejects.toThrow(RangeError);
    await expect(resolveYearOnlyEvent("org-1", 2027.5)).rejects.toThrow(RangeError);
    await expect(resolveYearOnlyEvent("org-1", 1999)).rejects.toThrow(RangeError);
    await expect(eventMatchesYear("org-1", "event-1", 2101)).rejects.toThrow(RangeError);
  });

  it("checks one event against a year by the same org-scoped rule", async () => {
    await expect(eventMatchesYear("org-1", "event-1", 2027)).resolves.toBe(false);
    const where = whereQuery();
    expect(where.params).toEqual(["org-1", "event-1", "2027-01-01", "2027-12-31", 2027]);
    // An event with no start date and no legacy mapping accepts any explicit year (playa-0i3qp.22).
    expect(where.sql).toContain('"events"."start_date" is null');
    expect(where.sql).toMatch(/not exists \(select 1 from "legacy_camp_year_details"/i);

    testDb.state.rows = [{ id: "event-1" }];
    await expect(eventMatchesYear("org-1", "event-1", 2027)).resolves.toBe(true);
  });
});
