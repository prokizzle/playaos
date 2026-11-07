import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { calls } = vi.hoisted(() => ({
  calls: {
    selectResults: [] as unknown[][],
    /** Each query's FROM table, its join conditions and its WHERE, in order. */
    selects: [] as { table: string; joins: unknown[]; where: unknown }[],
  },
}));

vi.mock("@playa-os/db/client", () => {
  function chain() {
    const record = { table: "", joins: [] as unknown[], where: undefined as unknown };
    const c = {
      from: (table: PgTable) => {
        record.table = getTableName(table);
        return c;
      },
      innerJoin: (_table: PgTable, on: unknown) => {
        record.joins.push(on);
        return c;
      },
      leftJoin: (_table: PgTable, on: unknown) => {
        record.joins.push(on);
        return c;
      },
      where: (where: unknown) => {
        record.where = where;
        calls.selects.push(record);
        const result = Promise.resolve(calls.selectResults.shift() ?? []);
        return Object.assign(result, { orderBy: () => result, groupBy: () => result });
      },
    };
    return c;
  }
  return { dbAdmin: { select: () => chain() } };
});

import { getGroupDashboard, listOpenShifts } from "./member-groups-dashboard";

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);
const ORG = "org-1";
const EVENT_A = "event-a";
const ANNUAL = { year: 2026 };

const member = (over: Record<string, unknown> = {}) => ({
  profileId: "p-1",
  membershipStatus: "active",
  role: "member",
  name: "Member",
  firstName: "M",
  lastName: "B",
  email: "m@b.com",
  phone: "5",
  emergencyContactName: "E",
  emergencyContactPhone: "6",
  tshirtSize: "M",
  invitedAt: null,
  supabaseUserId: "sb-1",
  ...over,
});

beforeEach(() => {
  calls.selectResults = [];
  calls.selects = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getGroupDashboard — annual path", () => {
  it("maps a leader-ingested member (registered, no account) into the dashboard", async () => {
    calls.selectResults.push(
      [member({ name: "Ingested Member", email: "new@example.com", supabaseUserId: null, phone: null })],
      [],
      [],
    );

    const result = await getGroupDashboard("group-1", ORG, ANNUAL);

    expect(result.members).toHaveLength(1);
    expect(result.members[0]).toMatchObject({ profileId: "p-1", accountState: "no_account", participating: true });
  });

  it("never filters on profiles.status — that is what hides leader-ingested members", async () => {
    // Guards the invariant STATICALLY: the camp-wide readiness query filters
    // `status IN ('active','approved')`, and leader-ingested members are created `registered`,
    // so a profile-status predicate here would hide every member a leader added. Membership
    // status is the correct filter. Resolved against this file's directory so it works in any cwd.
    const src = readFileSync(resolve(import.meta.dirname, "member-groups-dashboard.ts"), "utf8");
    const queryBody = src.slice(src.indexOf("export async function getGroupDashboard"));

    expect(queryBody).not.toMatch(/profiles\.status/);
    expect(queryBody).toContain("eq(memberGroupMembers.status,");
    // The caller resolves the scope; the query never picks a year itself.
    expect(src).not.toMatch(/getActiveYear|active-year/);
  });

  it("reads the given year's camp-year rows and that year's untagged shifts", async () => {
    calls.selectResults.push([member()], [], []);

    await getGroupDashboard("group-1", ORG, { year: 2031 });

    const [, campYears, signups] = calls.selects;
    expect(campYears?.table).toBe("member_camp_years");
    expect(render(campYears?.where).params).toEqual([ORG, 2031, "p-1"]);
    expect(signups?.table).toBe("shift_signups");
    const join = render(signups?.joins[0]);
    expect(join.params).toEqual([ORG, 2031]);
    expect(join.sql).toContain('"shifts"."event_id" is null');
  });

  it("reports every blank leader-trackable field as missing", async () => {
    calls.selectResults.push(
      // Whitespace must count as missing — `""` and "  " are not nullish.
      [member({ emergencyContactName: null, emergencyContactPhone: "   ", phone: "555", tshirtSize: "L" })],
      [{ profileId: "p-1", arrivalDate: "2026-08-25", departureDate: null }],
      [],
    );

    const result = await getGroupDashboard("group-1", ORG, ANNUAL);

    expect(result.members[0]?.missingFields).toEqual(
      expect.arrayContaining(["emergencyContactName", "emergencyContactPhone", "departureDate"]),
    );
    expect(result.members[0]?.missingFields).not.toContain("phone");
    expect(result.members[0]?.missingFields).not.toContain("arrivalDate");
    expect(result.members[0]).toMatchObject({ arrivalDate: "2026-08-25", departureDate: null });
    expect(result.incompleteCount).toBe(1);
  });

  it("counts shifts per member and flags those with none", async () => {
    calls.selectResults.push(
      [member(), member({ profileId: "p-2", supabaseUserId: "sb-2" })],
      [
        { profileId: "p-1", arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
        { profileId: "p-2", arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
      ],
      [{ userId: "p-1" }, { userId: "p-1" }],
    );

    const result = await getGroupDashboard("group-1", ORG, ANNUAL);

    expect(result.members.find((m) => m.profileId === "p-1")?.shiftCount).toBe(2);
    expect(result.members.find((m) => m.profileId === "p-2")?.shiftCount).toBe(0);
    expect(result.noShiftCount).toBe(1);
    // Annual path: everyone participates, as before events.
    expect(result.participantCount).toBe(2);
  });

  it("derives account state from real signals, not profile status", async () => {
    calls.selectResults.push([member({ invitedAt: "2026-07-01T00:00:00Z", supabaseUserId: null })], [], []);

    const result = await getGroupDashboard("group-1", ORG, ANNUAL);
    expect(result.members[0]?.accountState).toBe("invited");
  });

  it("returns empty without querying further when the group has no active members", async () => {
    calls.selectResults.push([]);

    await expect(getGroupDashboard("group-1", ORG, ANNUAL)).resolves.toEqual({
      members: [],
      participantCount: 0,
      incompleteCount: 0,
      noShiftCount: 0,
    });
    // The travel and signup queries must not run for an empty roster.
    expect(calls.selects).toHaveLength(1);
  });
});

describe("getGroupDashboard — event path", () => {
  const scope = { eventId: EVENT_A };

  it("reads member-visible participations of that event only, for the group's members", async () => {
    calls.selectResults.push([member(), member({ profileId: "p-2" })], [], []);

    await getGroupDashboard("group-1", ORG, scope);

    const travel = calls.selects[1];
    expect(travel?.table).toBe("event_participations");
    expect(render(travel?.where).params).toEqual([
      ORG,
      EVENT_A,
      "p-1",
      "p-2",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
    ]);
    expect(calls.selects.some((s) => s.table === "member_camp_years")).toBe(false);
  });

  it("splits participants from non-participants and counts only participants", async () => {
    calls.selectResults.push(
      [member({ name: "Going" }), member({ profileId: "p-2", name: "Not Going", phone: null })],
      [{ profileId: "p-1", arrivalDate: "2026-08-25", departureDate: null }],
      [],
    );

    const result = await getGroupDashboard("group-1", ORG, scope);

    const going = result.members.find((m) => m.profileId === "p-1");
    const notGoing = result.members.find((m) => m.profileId === "p-2");
    expect(going).toMatchObject({ participating: true, arrivalDate: "2026-08-25", departureDate: null });
    expect(going?.missingFields).toEqual(["departureDate"]);
    // A non-participant has no dates to chase for this event, only profile fields.
    expect(notGoing).toMatchObject({ participating: false, arrivalDate: null, departureDate: null });
    expect(notGoing?.missingFields).toEqual(["phone"]);
    expect(result).toMatchObject({ participantCount: 1, incompleteCount: 1, noShiftCount: 1 });
  });

  it("counts signups on the event's shifts that belong to the event or predate tagging", async () => {
    calls.selectResults.push([member()], [{ profileId: "p-1", arrivalDate: null, departureDate: null }], []);

    await getGroupDashboard("group-1", ORG, scope);

    const signups = calls.selects[2];
    const join = render(signups?.joins[0]);
    expect(join.params).toEqual([ORG, EVENT_A]);
    expect(join.sql).toContain('"shifts"."event_id" = $2');
    const where = render(signups?.where);
    expect(where.params).toEqual([ORG, "p-1", EVENT_A]);
    expect(where.sql).toContain('"shift_signups"."event_id" is null');
  });
});

describe("listOpenShifts", () => {
  const shift = (over: Record<string, unknown> = {}) => ({
    id: "s-1",
    shiftDate: "2026-08-29",
    startTime: "09:00:00",
    maxSlots: 2,
    typeName: "Kitchen",
    ...over,
  });

  it("computes today in the given timezone and scopes the event's shifts and signups", async () => {
    vi.useFakeTimers();
    // 05:00 UTC on the 30th is still the 29th in Los Angeles.
    vi.setSystemTime(new Date("2026-08-30T05:00:00.000Z"));
    calls.selectResults.push(
      [shift(), shift({ id: "s-2", maxSlots: 1 }), shift({ id: "s-3", maxSlots: null, typeName: null })],
      [{ shiftId: "s-2", taken: 1 }],
    );

    const result = await listOpenShifts(ORG, { eventId: EVENT_A }, "America/Los_Angeles");

    const [rows, counts] = calls.selects;
    expect(rows?.table).toBe("shifts");
    expect(render(rows?.where).params).toEqual([ORG, EVENT_A, true, "2026-08-29"]);
    expect(counts?.table).toBe("shift_signups");
    expect(render(counts?.where).params).toEqual([ORG, "s-1", "s-2", "s-3", EVENT_A]);
    // s-2 is full; s-3 has no limit.
    expect(result).toEqual([
      { id: "s-1", label: "2026-08-29 09:00 — Kitchen", slotsLeft: 2 },
      { id: "s-3", label: "2026-08-29 09:00 — Shift", slotsLeft: null },
    ]);
  });

  it("annual path: the year's untagged shifts, no signup event filter", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2031-08-30T12:00:00.000Z"));
    calls.selectResults.push([shift()], []);

    await listOpenShifts(ORG, ANNUAL, "America/Los_Angeles");

    const [rows, counts] = calls.selects;
    const where = render(rows?.where);
    // The scope's year, never the clock's.
    expect(where.params).toEqual([ORG, 2026, true, "2031-08-30"]);
    expect(where.sql).toContain('"shifts"."event_id" is null');
    expect(render(counts?.where).params).toEqual([ORG, "s-1"]);
  });

  it("skips the count query when no shift is open", async () => {
    calls.selectResults.push([]);

    await expect(listOpenShifts(ORG, ANNUAL, "UTC")).resolves.toEqual([]);
    expect(calls.selects).toHaveLength(1);
  });
});
