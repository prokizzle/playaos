import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { linkYearEvent, planYearEvent, YEAR_EVENT_AMBIGUOUS, YEAR_EVENT_OTHER_YEAR } from "./camp-year-event-sync";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

/** An executor that answers each statement with the next queued row set and records its SQL. */
function fakeExecutor(results: unknown[][]) {
  const statements: string[] = [];
  const dialect = new PgDialect();
  const db = {
    execute: async (query: SQL) => {
      statements.push(dialect.sqlToQuery(query).sql);
      return results.shift() ?? [];
    },
  };
  return { db: db as unknown as Parameters<typeof planYearEvent>[0], statements };
}

describe("planYearEvent (playa-0i3qp.11.2.65)", () => {
  it("returns the mapped event without reading candidates or locking", async () => {
    const { db, statements } = fakeExecutor([[{ target_event_id: EVENT }]]);

    await expect(planYearEvent(db, ORG, 2028)).resolves.toEqual({ link: "adopted", eventId: EVENT, blocker: null });
    expect(statements).toHaveLength(1);
    expect(statements.join(" ")).not.toContain("FOR UPDATE");
  });

  it("adopts the year's only event, reading candidates with no lock", async () => {
    const { db, statements } = fakeExecutor([[], [{ id: EVENT, status: "draft", source_year: null }]]);

    await expect(planYearEvent(db, ORG, 2028)).resolves.toEqual({ link: "adopted", eventId: EVENT, blocker: null });
    expect(statements.join(" ")).not.toContain("FOR UPDATE");
  });

  it("plans a mint for a year with no event, inserting nothing", async () => {
    const { db, statements } = fakeExecutor([[], []]);

    await expect(planYearEvent(db, ORG, 2028)).resolves.toEqual({ link: "mint", eventId: null, blocker: null });
    expect(statements.join(" ")).not.toContain("INSERT");
  });

  it("is ambiguous when several events claim the year", async () => {
    const { db } = fakeExecutor([
      [],
      [
        { id: EVENT, status: "published", source_year: null },
        { id: OTHER, status: "draft", source_year: null },
      ],
    ]);

    await expect(planYearEvent(db, ORG, 2028)).resolves.toEqual({
      link: "ambiguous",
      eventId: null,
      blocker: YEAR_EVENT_AMBIGUOUS,
    });
  });

  it("blocks an only event whose provenance names another year", async () => {
    const { db } = fakeExecutor([[], [{ id: EVENT, status: "published", source_year: 2027 }]]);

    await expect(planYearEvent(db, ORG, 2028)).resolves.toEqual({
      link: "blocked",
      eventId: null,
      blocker: YEAR_EVENT_OTHER_YEAR,
    });
  });
});

describe("linkYearEvent", () => {
  it("makes the same choice as planYearEvent, locking the candidates", async () => {
    const { db, statements } = fakeExecutor([[], [{ id: EVENT, status: "draft", source_year: null }]]);

    await expect(linkYearEvent(db, ORG, 2028)).resolves.toEqual({ link: "adopted", eventId: EVENT, blocker: null });
    expect(statements[1]).toContain("FOR UPDATE OF e");
  });
});
