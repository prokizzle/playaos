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
      return Promise.resolve(state.rows);
    },
    limit: (...args: unknown[]) => {
      mockLimit(...args);
      return Promise.resolve(state.rows);
    },
  });
  return { state, mockWhere, mockOrderBy, mockLimit, mockInnerJoin, query };
});

vi.mock("../client", () => ({ dbAdmin: { select: () => testDb.query } }));

import { getEventById, listEventParticipations, listEvents, resolveLegacyCampYearEvent } from "./events";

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
});
