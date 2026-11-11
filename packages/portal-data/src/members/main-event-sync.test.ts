import type { Tx } from "@playa-os/db";
import { getTableName, type SQL, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const writeAnnualMirror = vi.hoisted(() => vi.fn());
vi.mock("../participation/write", () => ({ writeAnnualMirror }));
const releaseSeats = vi.hoisted(() => vi.fn());
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));

import { lockAnnualYearRow, type PreEditYearRow, syncMainEventParticipation } from "./main-event-sync";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PARTICIPATION = "pppppppp-pppp-4ppp-8ppp-pppppppppppp";

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);

const calls = {
  selectResults: [] as unknown[][],
  selectWhere: [] as unknown[],
  locks: [] as string[],
  updates: [] as { set: Record<string, unknown>; where: unknown }[],
  inserts: [] as { values: Record<string, unknown>; set: Record<string, unknown> }[],
};

const tx = {
  select: () => {
    const chain = {
      from: () => chain,
      where: (where: unknown) => {
        calls.selectWhere.push(where);
        return chain;
      },
      for: (strength: string) => {
        calls.locks.push(strength);
        return chain;
      },
      limit: async () => calls.selectResults.shift() ?? [],
    };
    return chain;
  },
  update: () => ({
    set: (set: Record<string, unknown>) => ({
      where: async (where: unknown) => {
        calls.updates.push({ set, where });
      },
    }),
  }),
  insert: () => ({
    values: (values: Record<string, unknown>) => ({
      onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
        calls.inserts.push({ values, set });
      },
    }),
  }),
} as unknown as Tx;

const mainEvent = [{ eventId: EVENT }];
/** The main event's status, read FOR SHARE by the mirror's archived check (playa-0i3qp.11.2.33). */
const publishedEvent = [{ status: "published" }];
const OLD = "2030-01-01T00:00:00.000Z";
const MID = "2030-06-01T00:00:00.000Z";
const NEW = "2030-09-01T00:00:00.000Z";
const epRow = (over: Record<string, unknown> = {}) => [
  {
    id: PARTICIPATION,
    attendanceResponse: null,
    arrivalDate: null,
    departureDate: null,
    fieldsUpdatedAt: OLD,
    ...over,
  },
];
const participation = epRow();
const withDates = (arrivalDate: string | null, departureDate: string | null) => epRow({ arrivalDate, departureDate });
const yearRow = (over: Partial<PreEditYearRow> = {}): PreEditYearRow => ({
  attendanceResponse: null,
  arrivalDate: null,
  departureDate: null,
  wantsBikeRental: null,
  bikeTypePreference: null,
  updatedAt: MID,
  ...over,
});
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  releaseSeats.mockReset();
  calls.selectResults = [];
  calls.selectWhere = [];
  calls.locks = [];
  calls.updates = [];
  calls.inserts = [];
  writeAnnualMirror.mockReset();
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe("syncMainEventParticipation (playa-0i3qp.24)", () => {
  it("writes attendance and arrival to the main event's participation", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      attendanceResponse: "not_attending",
      arrivalDate: "2030-08-24",
    });
    expect(calls.updates).toHaveLength(1);
    expect(calls.updates[0]?.set).toMatchObject({ attendanceResponse: "not_attending", arrivalDate: "2030-08-24" });
    expect(render(calls.updates[0]?.where).params).toEqual([ORG, PARTICIPATION]);
    expect(calls.inserts).toEqual([]);
    // The seam decides from the locked row; a written event always gets the call (playa-0i3qp.5).
    expect(releaseSeats).toHaveBeenCalledWith(tx, { orgId: ORG, eventId: EVENT, profileId: PROFILE });
  });

  it("upserts bike interest into the main event's camp details", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { wantsBikeRental: true, bikeTypePreference: "ebike" });
    expect(calls.inserts).toHaveLength(1);
    expect(calls.inserts[0]?.values).toEqual({
      orgId: ORG,
      eventId: EVENT,
      participationId: PARTICIPATION,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
    expect(calls.inserts[0]?.set).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "ebike" });
    expect(calls.updates).toEqual([]);
  });

  it("writes only the fields present in the patch, keeping explicit nulls", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { attendanceResponse: null });
    expect(Object.keys(calls.updates[0]?.set ?? {}).sort()).toEqual(["attendanceResponse"]);
    expect(calls.updates[0]?.set.attendanceResponse).toBeNull();
  });

  it("scopes the main-event and participation lookups to the org", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { wantsBikeRental: false });
    const main = render(calls.selectWhere[0]);
    expect(main.sql).toContain('"legacy_camp_year_details"."org_id" = $1');
    expect(main.sql).toContain('"legacy_camp_year_details"."source_year" = $2');
    expect(main.params).toEqual([ORG, 2030]);
    expect(render(calls.selectWhere[1]).params).toEqual([ORG, EVENT]);
    expect(render(calls.selectWhere[2]).params).toEqual([ORG, EVENT, PROFILE]);
  });

  it("writes arrival and departure together when the pair stays valid", async () => {
    calls.selectResults = [mainEvent, publishedEvent, withDates("2030-08-20", "2030-09-01")];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      arrivalDate: "2030-08-24",
      departureDate: "2030-09-02",
    });
    expect(calls.updates[0]?.set).toMatchObject({ arrivalDate: "2030-08-24", departureDate: "2030-09-02" });
    expect(warn).not.toHaveBeenCalled();
  });

  it("skips an arrival later than the event's existing departure but keeps the other fields", async () => {
    calls.selectResults = [mainEvent, publishedEvent, withDates(null, "2030-08-25")];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      attendanceResponse: "attending",
      arrivalDate: "2030-08-28",
    });
    expect(calls.updates).toHaveLength(1);
    expect(Object.keys(calls.updates[0]?.set ?? {}).sort()).toEqual(["attendanceResponse"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      event: "event_dates_sync_skipped",
      reason: "explicit_date_conflict",
      orgId: ORG,
      profileId: PROFILE,
      eventId: EVENT,
      participationId: PARTICIPATION,
    });
  });

  it("checks a departure-only patch against the event's existing arrival", async () => {
    calls.selectResults = [mainEvent, publishedEvent, withDates("2030-08-26", null)];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { departureDate: "2030-08-24" });
    expect(calls.updates).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);

    warn.mockClear();
    calls.selectResults = [mainEvent, publishedEvent, withDates("2030-08-26", null)];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { departureDate: "2030-09-01" });
    expect(calls.updates[0]?.set).toMatchObject({ departureDate: "2030-09-01" });
    expect(calls.updates[0]?.set).not.toHaveProperty("arrivalDate");
    expect(warn).not.toHaveBeenCalled();
  });

  it("allows clearing a date even when the other side is set", async () => {
    calls.selectResults = [mainEvent, publishedEvent, withDates("2030-08-26", "2030-09-01")];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { arrivalDate: null });
    expect(calls.updates[0]?.set).toMatchObject({ arrivalDate: null });
    expect(warn).not.toHaveBeenCalled();
  });

  describe("pre-edit annual values (Copilot timestamp-tie finding)", () => {
    it("a preference-only edit keeps the newer annual wantsBikeRental instead of the stale event answer", async () => {
      calls.selectResults = [mainEvent, publishedEvent, participation, [{ wantsBikeRental: false, updatedAt: OLD }]];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { bikeTypePreference: "pedal" },
        yearRow({ wantsBikeRental: true, bikeTypePreference: "ebike" }),
      );
      expect(calls.inserts[0]?.values).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "pedal" });
      expect(calls.inserts[0]?.set).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "pedal" });
    });

    it("an attendance-only edit carries a pending annual arrival correction", async () => {
      calls.selectResults = [mainEvent, publishedEvent, epRow({ arrivalDate: "2030-08-20" })];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { attendanceResponse: "attending" },
        yearRow({ arrivalDate: "2030-08-24" }),
      );
      expect(calls.updates[0]?.set).toMatchObject({ attendanceResponse: "attending", arrivalDate: "2030-08-24" });
    });

    it("copies only the patched field when the event side is newer", async () => {
      calls.selectResults = [
        mainEvent,
        publishedEvent,
        epRow({ arrivalDate: "2030-08-20", fieldsUpdatedAt: NEW }),
        [{ wantsBikeRental: false, updatedAt: NEW }],
      ];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { attendanceResponse: "attending", bikeTypePreference: "pedal" },
        yearRow({ arrivalDate: "2030-08-24", wantsBikeRental: true }),
      );
      expect(Object.keys(calls.updates[0]?.set ?? {}).sort()).toEqual(["attendanceResponse"]);
      expect(calls.inserts[0]?.values).not.toHaveProperty("wantsBikeRental");
      expect(calls.inserts[0]?.values).toMatchObject({ bikeTypePreference: "pedal" });
    });

    it("applies the date-pair guard to a merged pair that includes a carried annual date", async () => {
      calls.selectResults = [mainEvent, publishedEvent, withDates(null, "2030-08-25")];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { attendanceResponse: "attending" },
        yearRow({ arrivalDate: "2030-08-28" }),
      );
      expect(Object.keys(calls.updates[0]?.set ?? {}).sort()).toEqual(["attendanceResponse"]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ reason: "carried_date_conflict" });
    });

    it("writes an explicit arrival and drops a conflicting carried departure (Seer finding)", async () => {
      calls.selectResults = [mainEvent, publishedEvent, participation];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { arrivalDate: "2030-08-26" },
        yearRow({ departureDate: "2030-08-24" }),
      );
      expect(calls.updates[0]?.set).toEqual({ arrivalDate: "2030-08-26" });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ reason: "carried_date_conflict" });
    });

    it("writes an explicit departure and drops a conflicting carried arrival", async () => {
      calls.selectResults = [mainEvent, publishedEvent, participation];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { departureDate: "2030-08-24" },
        yearRow({ arrivalDate: "2030-08-26" }),
      );
      expect(calls.updates[0]?.set).toEqual({ departureDate: "2030-08-24" });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ reason: "carried_date_conflict" });
    });

    it("still drops an explicit date that conflicts with the row, without carrying a date in its place", async () => {
      calls.selectResults = [mainEvent, publishedEvent, withDates(null, "2030-08-25")];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { attendanceResponse: "attending", arrivalDate: "2030-08-28" },
        yearRow({ arrivalDate: "2030-08-20" }),
      );
      expect(calls.updates[0]?.set).toEqual({ attendanceResponse: "attending" });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ reason: "explicit_date_conflict" });
    });

    it("writes a carried date that stays valid alongside the explicit one", async () => {
      calls.selectResults = [mainEvent, publishedEvent, participation];
      await syncMainEventParticipation(
        tx,
        ORG,
        PROFILE,
        2030,
        { arrivalDate: "2030-08-24" },
        yearRow({ departureDate: "2030-09-01" }),
      );
      expect(calls.updates[0]?.set).toEqual({ arrivalDate: "2030-08-24", departureDate: "2030-09-01" });
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it("treats a present-but-undefined field as not in the patch, never as a clear", async () => {
    calls.selectResults = [mainEvent, publishedEvent, epRow({ arrivalDate: "2030-08-20" })];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      attendanceResponse: "attending",
      arrivalDate: undefined,
      wantsBikeRental: undefined,
    });
    expect(calls.updates[0]?.set).toEqual({ attendanceResponse: "attending" });
    expect(calls.inserts).toEqual([]);

    calls.selectWhere = [];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { arrivalDate: undefined, bikeTypePreference: undefined });
    expect(calls.selectWhere).toEqual([]);
  });

  it("locks the participation and details rows it reads before deciding what to write", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation, []];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      attendanceResponse: "attending",
      wantsBikeRental: true,
    });
    // Main-event lookup is not locked; the main event is FOR SHARE (archived check); participation
    // and details reads (and their re-reads for the annual snapshot) are FOR UPDATE.
    expect(calls.selectWhere).toHaveLength(6);
    expect(calls.locks).toEqual(["share", "update", "update", "update", "update"]);
  });

  it("reconciles the annual row with the event's values under the patch (Copilot #4477827643)", async () => {
    calls.selectResults = [
      mainEvent,
      publishedEvent,
      epRow({ fieldsUpdatedAt: NEW }),
      [{ transportMode: "bus", updatedAt: NEW }],
      epRow({ attendanceResponse: "attending", fieldsUpdatedAt: NEW }),
    ];
    await syncMainEventParticipation(
      tx,
      ORG,
      PROFILE,
      2030,
      { attendanceResponse: "attending" },
      yearRow({ transportMode: "car", updatedAt: MID }),
    );
    expect(writeAnnualMirror).toHaveBeenCalledTimes(1);
    const [txArg, target, values] = writeAnnualMirror.mock.calls[0] ?? [];
    expect([txArg, target]).toEqual([tx, { orgId: ORG, profileId: PROFILE, year: 2030 }]);
    // The member's newer event transport replaces the stale annual one; the patch stays on top.
    expect(values).toMatchObject({ attendanceResponse: "attending", transportMode: "bus", shelterWizardDone: false });
  });

  it("leaves the annual row alone when no main event was written", async () => {
    calls.selectResults = [[]];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { attendanceResponse: "attending" });
    expect(writeAnnualMirror).not.toHaveBeenCalled();
  });

  it("leaves updated_at to the database triggers", async () => {
    calls.selectResults = [mainEvent, publishedEvent, participation];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      attendanceResponse: "attending",
      wantsBikeRental: true,
    });
    expect(calls.updates[0]?.set).not.toHaveProperty("updatedAt");
    expect(calls.inserts[0]?.set).not.toHaveProperty("updatedAt");
  });

  it("skips when the year has no main event", async () => {
    calls.selectResults = [[]];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { wantsBikeRental: true });
    expect(calls.selectWhere).toHaveLength(1);
    expect(calls.updates).toEqual([]);
    expect(calls.inserts).toEqual([]);
    expect(releaseSeats).not.toHaveBeenCalled();
  });

  it("skips when more than one event is mapped to the year", async () => {
    calls.selectResults = [[{ eventId: EVENT }, { eventId: "ffffffff-ffff-4fff-8fff-ffffffffffff" }]];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, { attendanceResponse: "attending" });
    expect(calls.selectWhere).toHaveLength(1);
    expect(calls.updates).toEqual([]);
    expect(calls.inserts).toEqual([]);
  });

  it("never creates a participation when the member has none in the main event", async () => {
    calls.selectResults = [mainEvent, publishedEvent, []];
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {
      wantsBikeRental: true,
      attendanceResponse: "attending",
    });
    expect(calls.updates).toEqual([]);
    expect(calls.inserts).toEqual([]);
  });

  it("does nothing for a patch with no event-scoped fields", async () => {
    await syncMainEventParticipation(tx, ORG, PROFILE, 2030, {});
    expect(calls.selectWhere).toEqual([]);
  });
});

describe("lockAnnualYearRow", () => {
  // Copilot #4489973957: every member writer locks profile -> member-year -> annual row, so a
  // missing-row insert (FK KEY SHARE on the profile) cannot deadlock against a self-profile save.
  it("locks the profile row, then the member-year advisory lock, then the annual row", async () => {
    const order: string[] = [];
    const row = { attendanceResponse: "attending" };
    const lockTx = {
      execute: async (query: unknown) => {
        order.push(`advisory:${render(query).params.join("|")}`);
      },
      select: () => {
        const chain = {
          from: (table: Table) => {
            order.push(`from:${getTableName(table)}`);
            return chain;
          },
          where: (where: unknown) => {
            order.push(`where:${render(where).params.join("|")}`);
            return chain;
          },
          for: (strength: string) => {
            order.push(`for:${strength}`);
            return chain;
          },
          limit: async () => [row],
        };
        return chain;
      },
    } as unknown as Tx;

    await expect(lockAnnualYearRow(lockTx, ORG, PROFILE, 2030)).resolves.toBe(row);
    expect(order).toEqual([
      "from:profiles",
      `where:${PROFILE}|${ORG}`,
      "for:update",
      `advisory:participation:${ORG}:${PROFILE}:2030`,
      "from:member_camp_years",
      `where:${ORG}|${PROFILE}|2030`,
      "for:update",
    ]);
  });
});
