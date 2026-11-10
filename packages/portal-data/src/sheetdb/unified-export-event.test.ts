import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recorder = vi.hoisted(() => {
  const queries: { conditions: SQL[] }[] = [];
  const select = () => {
    const recorded = { conditions: [] as SQL[] };
    queries.push(recorded);
    const chain: Record<string, unknown> = {};
    const keep = (condition?: SQL) => {
      if (condition) recorded.conditions.push(condition);
      return chain;
    };
    Object.assign(chain, {
      from: () => chain,
      leftJoin: (_table: unknown, condition: SQL) => keep(condition),
      innerJoin: (_table: unknown, condition: SQL) => keep(condition),
      where: (condition: SQL) => keep(condition),
      orderBy: () => chain,
      // biome-ignore lint/suspicious/noThenProperty: the chain stands in for an awaitable Drizzle query.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
    });
    return chain;
  };
  return { queries, select };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: recorder.select } }));

import { menuItems } from "@playa-os/db/schema";

import { eventOrLegacyYearRows, readEventExportSources } from "./unified-export-event";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const dialect = new PgDialect();

function rendered(conditions: SQL[]) {
  return conditions.map((condition) => dialect.sqlToQuery(condition));
}

describe("readEventExportSources", () => {
  beforeEach(() => recorder.queries.splice(0));

  it("bounds every scoped tab query by the organization and the selected event, never a year", async () => {
    const sources = await readEventExportSources(ORG_ID, EVENT_ID);

    expect(Object.keys(sources).sort()).toEqual(
      ["assignments", "campYears", "dues", "headcounts", "menu", "shelters", "shiftSignups"].sort(),
    );
    expect(recorder.queries).toHaveLength(7);
    for (const query of recorder.queries) {
      const parts = rendered(query.conditions);
      const params = parts.flatMap((part) => part.params);
      expect(params).toContain(ORG_ID);
      expect(params).toContain(EVENT_ID);
      for (const part of parts) expect(part.sql).not.toMatch(/"year" =/);
    }
  });

  it("scopes the participation detail join to the same event", async () => {
    await readEventExportSources(ORG_ID, EVENT_ID);
    const [join] = rendered(recorder.queries[0]?.conditions ?? []);
    expect(join?.sql).toContain('"camp_participation_details"."event_id"');
    expect(join?.params).toEqual(expect.arrayContaining([ORG_ID, EVENT_ID]));
  });

  it("takes the event's legacy year-keyed shelters, shifts and menu items (playa-0i3qp.11.2.56)", async () => {
    await readEventExportSources(ORG_ID, EVENT_ID);
    // assignments (shelter join), shift signups (shift join), menu, shelters.
    for (const [index, table] of [
      [1, "shelters"],
      [2, "shifts"],
      [5, "menu_items"],
      [6, "shelters"],
    ] as const) {
      const parts = rendered(recorder.queries[index]?.conditions ?? []);
      const legacy = parts.find((part) => part.sql.includes("legacy_camp_year_details"));
      expect(legacy?.sql, `query ${index}`).toContain(`"${table}"."event_id" is null`);
      expect(legacy?.sql).toContain(`lcy.source_year = "${table}"."year"`);
      expect(legacy?.params).toEqual(expect.arrayContaining([ORG_ID, EVENT_ID]));
    }
  });
});

describe("eventOrLegacyYearRows", () => {
  it("matches the event's rows, or event-less rows from its camp-year provenance in the same org", () => {
    const query = dialect.sqlToQuery(eventOrLegacyYearRows(menuItems, ORG_ID, EVENT_ID));
    expect(query.sql.replace(/\s+/g, " ")).toBe(
      '("menu_items"."event_id" = $1 or ("menu_items"."event_id" is null and exists ( select 1 from "legacy_camp_year_details" lcy where lcy.org_id = $2 and lcy.event_id = $3 and lcy.source_year = "menu_items"."year" )))',
    );
    expect(query.params).toEqual([EVENT_ID, ORG_ID, EVENT_ID]);
  });
});
