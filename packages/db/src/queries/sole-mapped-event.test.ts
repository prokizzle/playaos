import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { meetings } from "../schema/meetings";
import { eventOrSoleMappedYearRows, soleMappedEventSql } from "./sole-mapped-event";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const dialect = new PgDialect();

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

describe("soleMappedEventSql (playa-0i3qp.11.101)", () => {
  it("requires the event's provenance row for the year and no other event mapped to that year", () => {
    const query = dialect.sqlToQuery(soleMappedEventSql(ORG_ID, EVENT_ID, 2043));
    expect(flat(query.sql)).toBe(
      "exists ( select 1 from legacy_camp_year_details lcy where lcy.org_id = $1 and lcy.event_id = $2 and lcy.source_year = $3 and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id ) )",
    );
    expect(query.params).toEqual([ORG_ID, EVENT_ID, 2043]);
  });

  it("compares against the outer row's year column when given one", () => {
    const query = dialect.sqlToQuery(soleMappedEventSql(ORG_ID, EVENT_ID, meetings.year));
    expect(query.sql).toContain('lcy.source_year = "meetings"."year"');
    expect(query.params).toEqual([ORG_ID, EVENT_ID]);
  });
});

describe("eventOrSoleMappedYearRows (playa-0i3qp.11.101)", () => {
  it("takes the event's rows, or event-less rows of the year the event is the sole mapping of", () => {
    const query = dialect.sqlToQuery(eventOrSoleMappedYearRows(meetings, ORG_ID, EVENT_ID));
    const text = flat(query.sql);
    expect(text.startsWith('("meetings"."event_id" = $1 or ("meetings"."event_id" is null and exists (')).toBe(true);
    expect(text).toContain('lcy.source_year = "meetings"."year"');
    expect(text).toContain("lcy_other.event_id <> lcy.event_id");
    expect(query.params).toEqual([EVENT_ID, ORG_ID, EVENT_ID]);
  });
});
