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

import {
  campParticipationDetails,
  eventParticipations,
  legacyCampYearDetails,
  memberCampYears,
} from "@playa-os/db/schema";

import { readMemberBikeInterest } from "./member-bike-interest";

const dialect = new PgDialect();
const ORG = "org-1";
const MEMBER = "profile-1";
const OLD = "2026-03-01T00:00:00.000Z";
const NEW = "2026-06-01T00:00:00.000Z";

const joinOn = (table: unknown) => {
  const join = h.calls.joins.find((j) => j.table === table);
  if (!join) throw new Error("join not found");
  return dialect.sqlToQuery(join.on);
};

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    wantsBikeRental: true,
    bikeTypePreference: "ebike",
    detailsUpdatedAt: NEW,
    yearWantsBikeRental: false,
    yearBikeTypePreference: null,
    yearUpdatedAt: OLD,
    mainEventId: null,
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

    const legacy = joinOn(legacyCampYearDetails);
    expect(legacy.params).toEqual([ORG, "event-a", 2026, ORG, "event-a", 2026]);
    // Only the year's sole camp-year mapping falls back (playa-0i3qp.11.101).
    expect(legacy.sql).toContain("lcy_other.event_id <> lcy.event_id");

    const annual = joinOn(memberCampYears);
    expect(annual.params).toEqual([ORG, 2026]);
    expect(annual.sql).toContain('"member_camp_years"."user_id" = "event_participations"."profile_id"');
  });

  it("returns A's camp_participation_details answer, not the annual row, for a non-main event", async () => {
    // A newer annual "no" must not leak into a work weekend that is not the year's main event.
    h.calls.rows = [eventRow({ yearWantsBikeRental: false, yearUpdatedAt: "2026-12-01T00:00:00.000Z" })];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
  });

  it("falls back to the annual row on the year's main event when details have no answer", async () => {
    h.calls.rows = [
      eventRow({
        mainEventId: "event-a",
        wantsBikeRental: null,
        bikeTypePreference: null,
        yearWantsBikeRental: true,
        yearBikeTypePreference: "pedal",
      }),
    ];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: true,
      bikeTypePreference: "pedal",
    });
  });

  it("prefers the strictly newer annual answer on the main event, taking both fields from it", async () => {
    h.calls.rows = [
      eventRow({ mainEventId: "event-a", detailsUpdatedAt: OLD, yearUpdatedAt: NEW, yearWantsBikeRental: false }),
    ];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toEqual({
      participating: true,
      wantsBikeRental: false,
      bikeTypePreference: null,
    });
  });

  it("keeps the details answer on the main event when it is newer", async () => {
    h.calls.rows = [eventRow({ mainEventId: "event-a" })];

    await expect(readMemberBikeInterest(ORG, scope, MEMBER)).resolves.toMatchObject({
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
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
