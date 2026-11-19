import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  calls: {
    from: undefined as unknown,
    joins: [] as { table: unknown; on: SQL }[],
    where: undefined as SQL | undefined,
    rows: [] as unknown[],
  },
}));

/** A select chain that records the table, joins and filter, then resolves `calls.rows`. */
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const chain = {
        from: (table: unknown) => {
          h.calls.from = table;
          return chain;
        },
        leftJoin: (table: unknown, on: SQL) => {
          h.calls.joins.push({ table, on });
          return chain;
        },
        where: (where: SQL) => {
          h.calls.where = where;
          return chain;
        },
        limit: () => Promise.resolve(h.calls.rows),
      };
      return chain;
    },
  },
}));

import { campParticipationDetails, eventParticipations, memberCampYears } from "@playa-os/db/schema";

import { readMemberBikeInterest } from "./member-bike-interest";

const dialect = new PgDialect();
const ORG = "org-1";
const MEMBER = "profile-1";

const joinOn = (table: unknown) => {
  const join = h.calls.joins.find((j) => j.table === table);
  if (!join) throw new Error("join not found");
  return dialect.sqlToQuery(join.on);
};

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    wantsBikeRental: true,
    bikeTypePreference: "ebike",
    ...overrides,
  };
}

beforeEach(() => {
  h.calls.from = undefined;
  h.calls.joins = [];
  h.calls.where = undefined;
  h.calls.rows = [];
});

describe("readMemberBikeInterest on an event", () => {
  const scope = { eventId: "event-a", year: 2026 };

  it("reads one member's participation in event A, joining details on org, event and participation", async () => {
    h.calls.rows = [eventRow()];

    await readMemberBikeInterest(ORG, scope, MEMBER);

    expect(h.calls.from).toBe(eventParticipations);
    const where = dialect.sqlToQuery(h.calls.where as SQL);
    expect(where.params).toEqual([ORG, "event-a", MEMBER]);
    expect(where.sql).toContain('"event_participations"."profile_id"');

    const details = joinOn(campParticipationDetails);
    expect(details.params).toEqual([ORG, "event-a"]);
    expect(details.sql).toContain('"camp_participation_details"."participation_id" = "event_participations"."id"');

    // The annual row is never read on an event (playa-0i3qp.25).
    expect(h.calls.joins.map((j) => j.table)).not.toContain(memberCampYears);
    const joinSql = h.calls.joins.map((j) => dialect.sqlToQuery(j.on).sql).join(" ");
    expect(joinSql).not.toContain("member_camp_years");
    expect(joinSql).not.toContain("legacy_camp_year_details");
  });

  it("returns the event's camp_participation_details answer", async () => {
    h.calls.rows = [eventRow()];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
  });

  it("returns no answer when the event's details have none, even on the year's main event", async () => {
    h.calls.rows = [eventRow({ wantsBikeRental: null, bikeTypePreference: null })];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: null,
      bikeTypePreference: null,
    });
  });

  it("reports a member with no participation in the event as not participating", async () => {
    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({ participating: false });
  });
});

describe("readMemberBikeInterest on the annual path", () => {
  it("reads member_camp_years for the rendered year only, scoped by org and member", async () => {
    h.calls.rows = [{ wantsBikeRental: true, bikeTypePreference: "pedal" }];

    await expect(readMemberBikeInterest(ORG, { eventId: null, year: 2026 }, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: true,
      bikeTypePreference: "pedal",
    });

    expect(h.calls.from).toBe(memberCampYears);
    expect(h.calls.joins).toEqual([]);
    expect(dialect.sqlToQuery(h.calls.where as SQL).params).toEqual([ORG, MEMBER, 2026]);
  });

  it("returns no answer when the member has no annual row yet", async () => {
    await expect(readMemberBikeInterest(ORG, { eventId: null, year: 2026 }, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: null,
      bikeTypePreference: null,
    });
  });
});
