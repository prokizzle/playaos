import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { reads, rows } = vi.hoisted(() => ({
  reads: [] as { table: PgTable; where: SQL }[],
  rows: { current: [] as unknown[] },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: (table: PgTable) => ({
        where: (where: SQL) => {
          reads.push({ table, where });
          return Promise.resolve(rows.current);
        },
      }),
    }),
  },
}));

import { scopeAttendance } from "./scope-attendance";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const dialect = new PgDialect();

function rendered(where: SQL) {
  return dialect.sqlToQuery(where);
}

describe("scopeAttendance", () => {
  beforeEach(() => {
    reads.length = 0;
    rows.current = [{ userId: "m1", arrivalDate: "2027-08-20", departureDate: "2027-09-02" }];
  });

  it("reads nothing for an empty member list", async () => {
    const dates = await scopeAttendance(ORG, { year: 2027, eventId: EVENT }, []);
    expect(dates.size).toBe(0);
    expect(reads).toHaveLength(0);
  });

  it("reads the event's participants for an event scope", async () => {
    const dates = await scopeAttendance(ORG, { year: 2027, eventId: EVENT }, ["m1"]);

    expect(reads).toHaveLength(1);
    expect(getTableName(reads[0].table)).toBe(getTableName(eventParticipations));
    expect(rendered(reads[0].where).params).toEqual(expect.arrayContaining([ORG, EVENT]));
    expect(dates.has("m1")).toBe(true);
  });

  it("reads the members' annual rows for that year when the scope has no event", async () => {
    const dates = await scopeAttendance(ORG, { year: 2027 }, ["m1", "m2"]);

    expect(reads).toHaveLength(1);
    expect(getTableName(reads[0].table)).toBe(getTableName(memberCampYears));
    const query = rendered(reads[0].where);
    expect(query.sql).toContain('"year"');
    expect(query.params).toEqual(expect.arrayContaining([ORG, 2027, "m1", "m2"]));
    expect(dates.has("m1")).toBe(true);
  });
});
