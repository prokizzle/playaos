import type { Tx } from "@playa-os/db";
import { campParticipationDetails, eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { getTableColumns, getTableName, type SQL } from "drizzle-orm";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
const { releaseSeats } = vi.hoisted(() => ({ releaseSeats: vi.fn() }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));

import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_IDENTITY_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  ANNUAL_TO_CAMP_DETAILS,
  ANNUAL_TO_PARTICIPATION,
  annualRowToCampDetailsColumns,
  createModeFromDecision,
  participationStatusForCreate,
  participationStatusFromDecision,
  participationStatusFromRsvp,
  toSnakeCase,
} from "./field-map";
import { writeParticipation } from "./write";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PARTICIPATION = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

describe("participation field map", () => {
  it("classifies every member_camp_years column exactly once", () => {
    const annual = Object.keys(getTableColumns(memberCampYears)).sort();
    const classified = [...ANNUAL_IDENTITY_FIELDS, ...ANNUAL_PARTICIPATION_FIELDS, ...ANNUAL_CAMP_DETAILS_FIELDS];
    expect(new Set(classified).size).toBe(classified.length);
    expect([...classified].sort()).toEqual(annual);
  });

  it("names real columns on both sides, with the SQL names the backfill writes", () => {
    const annual = getTableColumns(memberCampYears);
    const participation = getTableColumns(eventParticipations);
    const details = getTableColumns(campParticipationDetails);
    for (const [from, to] of Object.entries(ANNUAL_TO_PARTICIPATION)) {
      expect(annual[from as keyof typeof annual]?.name).toBe(toSnakeCase(from));
      expect(participation[to as keyof typeof participation]?.name).toBe(toSnakeCase(to));
    }
    for (const [from, to] of Object.entries(ANNUAL_TO_CAMP_DETAILS)) {
      expect(annual[from as keyof typeof annual]?.name).toBe(toSnakeCase(from));
      expect(details[to as keyof typeof details]?.name).toBe(toSnakeCase(to));
    }
  });

  it("renames build week and strike to the crew columns", () => {
    expect(ANNUAL_TO_CAMP_DETAILS.isBuildWeek).toBe("isBuildCrew");
    expect(ANNUAL_TO_CAMP_DETAILS.isStrike).toBe("isStrikeCrew");
  });

  it("maps a raw annual row to details columns, nulling missing values", () => {
    const columns = annualRowToCampDetailsColumns({ is_build_week: true, ticket_status: "have_ticket", other: 1 });
    expect(columns).toMatchObject({ is_build_crew: true, ticket_status: "have_ticket", is_strike_crew: null });
    expect(Object.keys(columns)).toHaveLength(ANNUAL_CAMP_DETAILS_FIELDS.length);
    expect(columns).not.toHaveProperty("other");
  });

  it("shares the backfill's participation status rules", () => {
    expect(participationStatusFromDecision("approved")).toBe("confirmed");
    expect(participationStatusFromDecision("waitlisted")).toBe("waitlisted");
    expect(participationStatusFromDecision("rejected")).toBe("declined");
    expect(participationStatusFromDecision(null)).toBe("legacy_unknown");
    expect(participationStatusFromRsvp("cancelled")).toBe("cancelled");
    expect(participationStatusFromRsvp("maybe")).toBe("legacy_unknown");
    expect(participationStatusForCreate("approved")).toBe("confirmed");
    expect(participationStatusForCreate("pending")).toBe("pending");
    expect(participationStatusForCreate("legacy_unknown")).toBe("legacy_unknown");
  });

  it.each(["approved", "waitlisted", "rejected", "pending", null, undefined])(
    "creates an imported participation with the backfill's status for decision %s (playa-0i3qp.11.5.16)",
    (decision) => {
      expect(participationStatusForCreate(createModeFromDecision(decision))).toBe(
        participationStatusFromDecision(decision),
      );
    },
  );
});

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);

interface Write {
  table: string;
  kind: "insert" | "update";
  values: Record<string, unknown>;
  conflictSet?: Record<string, unknown>;
  where?: unknown;
}

const calls = {
  selectResults: [] as unknown[][],
  /**
   * When set, the event's status rows for `assertEventWritable` (the only `events` read that locks
   * FOR SHARE after its limit), so a test's queue does not depend on where in the lock order the
   * event check runs. Null leaves every read on `selectResults`.
   */
  eventStatus: null as unknown[][] | null,
  selects: [] as { table: string; where: unknown }[],
  insertReturning: [] as unknown[][],
  writes: [] as Write[],
  /** Advisory locks, with how many selects ran before each one. */
  executes: [] as { query: unknown; afterSelects: number }[],
  /** Row locks in the order taken: `table:strength`, with how many advisory locks preceded each. */
  rowLocks: [] as { lock: string; afterExecutes: number }[],
};

const tx = {
  execute: async (query: unknown) => {
    calls.executes.push({ query, afterSelects: calls.selects.length });
    return [];
  },
  select: () => {
    let table = "";
    const chain = {
      from: (t: PgTable) => {
        table = getTableName(t);
        return chain;
      },
      leftJoin: () => chain,
      where: (where: unknown) => {
        // The org KEY SHARE (`lockOrgKeyShare`) is a lock, not a read: it is pinned in `rowLocks`.
        if (table !== "organizations") calls.selects.push({ table, where });
        return chain;
      },
      for: (strength: string) => {
        calls.rowLocks.push({ lock: `${table}:${strength}`, afterExecutes: calls.executes.length });
        return chain;
      },
      // `assertEventWritable` locks after the limit (`.limit(1).for("share")`); other reads lock first.
      limit: () => ({
        // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
        then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
          Promise.resolve(calls.selectResults.shift() ?? []).then(resolve, reject),
        for: (strength: string) => {
          calls.rowLocks.push({ lock: `${table}:${strength}`, afterExecutes: calls.executes.length });
          if (table === "organizations" && strength === "key share") return Promise.resolve([{ id: ORG }]);
          const queue =
            table === "events" && strength === "share" && calls.eventStatus ? calls.eventStatus : calls.selectResults;
          return Promise.resolve(queue.shift() ?? []);
        },
      }),
    };
    return chain;
  },
  update: (t: PgTable) => ({
    set: (values: Record<string, unknown>) => ({
      where: async (where: unknown) => {
        calls.writes.push({ table: getTableName(t), kind: "update", values, where });
      },
    }),
  }),
  insert: (t: PgTable) => ({
    values: (values: Record<string, unknown>) => {
      const write: Write = { table: getTableName(t), kind: "insert", values };
      calls.writes.push(write);
      return {
        onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
          write.conflictSet = set;
        },
        onConflictDoNothing: () => ({ returning: async () => calls.insertReturning.shift() ?? [] }),
      };
    },
  }),
} as unknown as Tx;

const participationRow = (over: Record<string, unknown> = {}) => [
  {
    id: PARTICIPATION,
    attendanceResponse: null,
    arrivalDate: null,
    departureDate: null,
    fieldsUpdatedAt: "2030-01-01T00:00:00.000Z",
    ...over,
  },
];
const writesTo = (table: string) => calls.writes.filter((write) => write.table === table);
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  calls.selectResults = [];
  calls.eventStatus = null;
  calls.selects = [];
  calls.insertReturning = [];
  calls.writes = [];
  calls.executes = [];
  calls.rowLocks = [];
  releaseSeats.mockReset();
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe("writeParticipation — event scope", () => {
  const scope = { eventId: EVENT_B };

  beforeEach(() => {
    calls.eventStatus = [[{ status: "published" }]];
  });

  it("returns 404 for an event outside the organization, before any write", async () => {
    calls.eventStatus = [[]];
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope },
        { ticketStatus: "have_ticket" },
        { create: false },
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(render(calls.selects[0]?.where).params).toEqual([ORG, EVENT_B]);
    expect(calls.writes).toEqual([]);
  });

  it("refuses an archived event with EventReadOnlyError, holding it FOR SHARE, before any write", async () => {
    calls.eventStatus = [[{ status: "archived" }]];
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope },
        { ticketStatus: "have_ticket" },
        { create: "pending" },
      ),
    ).rejects.toBeInstanceOf(EventReadOnlyError);
    // The member's rows come first and the event last, the order registration takes them in
    // (playa-0i3qp.11.2.33), so the two cannot deadlock on one member.
    expect(calls.rowLocks.map((lock) => lock.lock)).toEqual([
      "organizations:key share",
      "profiles:update",
      "events:share",
    ]);
    expect(calls.writes).toEqual([]);
    expect(releaseSeats).not.toHaveBeenCalled();
  });

  it("writes participation and renamed camp details for an unmapped event, never the annual row", async () => {
    calls.selectResults = [[], participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending", isBuildWeek: true, isStrike: false, ticketStatus: undefined },
      { create: false },
    );
    expect(writesTo("event_participations")).toMatchObject([
      { kind: "update", values: { attendanceResponse: "attending" } },
    ]);
    expect(render(writesTo("event_participations")[0]?.where).params).toEqual([ORG, PARTICIPATION]);
    expect(writesTo("camp_participation_details")[0]?.values).toEqual({
      orgId: ORG,
      eventId: EVENT_B,
      participationId: PARTICIPATION,
      isBuildCrew: true,
      isStrikeCrew: false,
    });
    expect(writesTo("member_camp_years")).toEqual([]);
    expect(result).toEqual({
      annualYear: null,
      event: { status: "written", eventId: EVENT_B, participationId: PARTICIPATION, created: false },
    });
    expect(releaseSeats).toHaveBeenCalledExactlyOnceWith(tx, { orgId: ORG, eventId: EVENT_B, profileId: PROFILE });
  });

  it("also writes member_camp_years when the event is the year's only mapped main event", async () => {
    calls.selectResults = [
      [{ sourceYear: 2030 }],
      [{ eventId: EVENT_A }],
      [],
      participationRow(),
      [],
      participationRow({ arrivalDate: "2030-08-24" }),
    ];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      { arrivalDate: "2030-08-24" },
      { create: false },
    );
    const [annual] = writesTo("member_camp_years");
    expect(annual?.values).toMatchObject({ userId: PROFILE, year: 2030, orgId: ORG, arrivalDate: "2030-08-24" });
    expect(annual?.conflictSet).toMatchObject({ arrivalDate: "2030-08-24" });
    // No annual row and no details row: the NOT NULL annual column takes its default, never null.
    expect(annual?.values.shelterWizardDone).toBe(false);
    expect(annual?.conflictSet?.shelterWizardDone).toBe(false);
    expect(result.annualYear).toBe(2030);
    expect(releaseSeats).toHaveBeenCalledExactlyOnceWith(tx, { orgId: ORG, eventId: EVENT_A, profileId: PROFILE });
  });

  it("writes an event time the annual `time` column would reject as null, not the raw text", async () => {
    const details = {
      updatedAt: "2030-01-01T00:00:00Z",
      burnerBusArrivalTime: "around noon",
      burnerAirArrivalTime: "14:30",
    };
    calls.selectResults = [
      [{ sourceYear: 2030 }],
      [{ eventId: EVENT_A }],
      [],
      participationRow(),
      [details],
      participationRow({ arrivalDate: "2030-08-24" }),
    ];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      { arrivalDate: "2030-08-24" },
      { create: false },
    );
    const [annual] = writesTo("member_camp_years");
    expect(annual?.conflictSet).toMatchObject({ burnerBusArrivalTime: null, burnerAirArrivalTime: "14:30" });
  });

  it("locks the annual row before the participation, scoped by org, member and year", async () => {
    calls.selectResults = [[{ sourceYear: 2030 }], [{ eventId: EVENT_A }], [], participationRow()];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      {},
      { create: false },
    );
    // The event check comes after the member's rows and before the participation, the order
    // registration takes them in (playa-0i3qp.11.2.33).
    expect(calls.selects.map((select) => select.table)).toEqual([
      "legacy_camp_year_details",
      "legacy_camp_year_details",
      "profiles",
      "member_camp_years",
      "events",
      "event_participations",
    ]);
    expect(render(calls.selects[3]?.where).params).toEqual([ORG, PROFILE, 2030]);
    expect(calls.writes).toEqual([]);
    // The member-year advisory lock comes before the annual and participation reads (deadlock-free
    // even when the annual row does not exist yet).
    expect(calls.executes).toHaveLength(1);
    expect(calls.executes[0]?.afterSelects).toBe(3);
    const lock = render(calls.executes[0]?.query);
    expect(lock.sql).toContain("pg_advisory_xact_lock(hashtextextended(");
    expect(lock.params).toEqual([`participation:${ORG}:${PROFILE}:2030`]);
  });

  it("writes the event's values to the annual row, so a stale annual date cannot win later", async () => {
    const before = { arrivalDate: "2030-08-20", updatedAt: "2030-06-01T00:00:00Z" };
    const event = { arrivalDate: "2030-08-22", fieldsUpdatedAt: "2030-07-01T00:00:00Z" };
    calls.selectResults = [
      [{ sourceYear: 2030 }],
      [{ eventId: EVENT_A }],
      [before],
      participationRow(event),
      [],
      participationRow(event),
      [{ ticketStatus: "have_ticket", updatedAt: "2030-07-02T00:00:00Z" }],
    ];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      { ticketStatus: "have_ticket" },
      { create: false },
    );
    expect(writesTo("event_participations")).toEqual([]);
    const [annual] = writesTo("member_camp_years");
    expect(annual?.conflictSet).toMatchObject({
      arrivalDate: "2030-08-22",
      ticketStatus: "have_ticket",
      isBuildWeek: null,
    });
    expect(Object.keys(annual?.conflictSet ?? {})).toHaveLength(
      ANNUAL_PARTICIPATION_FIELDS.length + ANNUAL_CAMP_DETAILS_FIELDS.length + 1,
    );
  });

  it("carries the winning annual values into a created main-event participation", async () => {
    const before = { attendanceResponse: "attending", ticketStatus: "have_ticket", updatedAt: "2030-06-01T00:00:00Z" };
    calls.selectResults = [
      [{ sourceYear: 2030 }],
      [{ eventId: EVENT_A }],
      [before],
      [],
      [],
      participationRow({ attendanceResponse: "attending" }),
      [{ ticketStatus: "have_ticket", updatedAt: "2030-07-02T00:00:00Z" }],
    ];
    calls.insertReturning = [participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      {},
      { create: "approved" },
    );
    const [insert, update] = writesTo("event_participations");
    expect(insert?.values).toMatchObject({ status: "confirmed", eventId: EVENT_A });
    expect(update?.values).toEqual({ attendanceResponse: "attending" });
    expect(writesTo("camp_participation_details")[0]?.values).toMatchObject({ ticketStatus: "have_ticket" });
    expect(writesTo("member_camp_years")[0]?.conflictSet).toMatchObject({
      attendanceResponse: "attending",
      ticketStatus: "have_ticket",
    });
    expect(result).toMatchObject({ annualYear: 2030, event: { status: "written", created: true } });
  });

  it("does not create a member_camp_years row for a bare created participation", async () => {
    calls.selectResults = [[{ sourceYear: 2030 }], [{ eventId: EVENT_A }], [], [], []];
    calls.insertReturning = [participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      {},
      { create: "pending" },
    );
    expect(writesTo("event_participations")[0]).toMatchObject({ kind: "insert", values: { status: "pending" } });
    expect(writesTo("member_camp_years")).toEqual([]);
    expect(result).toMatchObject({ annualYear: null, event: { status: "written", created: true } });
  });

  it("does not write member_camp_years when the event's year maps to several events", async () => {
    calls.selectResults = [[{ sourceYear: 2030 }], [{ eventId: EVENT_A }, { eventId: EVENT_B }], participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      { arrivalDate: "2030-08-24" },
      { create: false },
    );
    expect(writesTo("member_camp_years")).toEqual([]);
    expect(result.annualYear).toBeNull();
  });

  it("never creates a participation with create=false", async () => {
    calls.selectResults = [[], []];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: false },
    );
    expect(calls.writes).toEqual([]);
    expect(result).toEqual({
      annualYear: null,
      event: { status: "skipped", reason: "no_participation", eventId: EVENT_B },
    });
    expect(releaseSeats).not.toHaveBeenCalled();
  });

  it("creates a participation with the create mode's status", async () => {
    calls.selectResults = [[], []];
    calls.insertReturning = [participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: "approved" },
    );
    expect(writesTo("event_participations")[0]).toMatchObject({
      kind: "insert",
      values: { orgId: ORG, eventId: EVENT_B, profileId: PROFILE, status: "confirmed" },
    });
    expect(result.event).toMatchObject({ status: "written", created: true });
  });

  it("returns the pre-edit values read after the participation lock when asked (capturePreEdit)", async () => {
    calls.selectResults = [[], participationRow(), [{ attendanceResponse: "undecided", ticketNotes: "old" }]];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: false, capturePreEdit: true },
    );
    expect(result.preEdit).toEqual({ attendanceResponse: "undecided", ticketNotes: "old" });
    // The read follows the participation's FOR UPDATE, so no writer can change it in between.
    expect(calls.rowLocks.map((lock) => lock.lock)).toContain("event_participations:update");
    expect(calls.selects.at(-1)?.table).toBe("event_participations");
    expect(calls.selects.filter((select) => select.table === "event_participations")).toHaveLength(2);
  });

  it("rejects an arrival after the departure already on the participation", async () => {
    calls.selectResults = [[], participationRow({ departureDate: "2030-08-25" })];
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope },
        { arrivalDate: "2030-08-28" },
        { create: false },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(calls.writes).toEqual([]);
  });
});

describe("writeParticipation — year scope", () => {
  const scope = { year: 2030 };

  it("gives untouched annual fields the event's winning values, so a stale one cannot win on the next edit", async () => {
    calls.selectResults = [
      [{ isBuildWeek: false, ticketNotes: null, updatedAt: "2030-06-01T00:00:00.000Z" }],
      [{ eventId: EVENT_A }],
      [{ status: "published" }],
      participationRow(),
      [{ isBuildCrew: true, ticketNotes: null, updatedAt: "2030-07-01T00:00:00.000Z" }],
      participationRow(),
      [{ isBuildCrew: true, ticketNotes: "late", updatedAt: "2030-09-01T00:00:00.000Z" }],
    ];
    await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, { ticketNotes: "late" }, { create: false });
    expect(writesTo("camp_participation_details")[0]?.values).not.toHaveProperty("isBuildCrew");
    const [annual] = writesTo("member_camp_years");
    expect(annual?.conflictSet).toMatchObject({ ticketNotes: "late", isBuildWeek: true, shelterWizardDone: false });
    // The mirror runs first, so the annual row is written once, last.
    expect(calls.writes.at(-1)?.table).toBe("member_camp_years");
    expect(writesTo("member_camp_years")).toHaveLength(1);
  });

  it("refuses an annual date that would end up after the main event's departure (playa-0i3qp.11.2.36)", async () => {
    // Before, the annual row stored the inverted pair and the event dropped the date with a warning.
    calls.selectResults = [
      [],
      [{ eventId: EVENT_A }],
      [{ status: "published" }],
      participationRow({ departureDate: "2030-08-25" }),
      [],
      participationRow({ departureDate: "2030-08-25" }),
    ];
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope },
        { arrivalDate: "2030-08-28" },
        { create: false },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION", message: "Arrival date must be on or before departure date" });
    expect(writesTo("member_camp_years")).toEqual([]);
  });

  it("refuses a pair that would invert the annual row when the year has no main event", async () => {
    calls.selectResults = [[{ departureDate: "2030-08-25", updatedAt: "2030-06-01T00:00:00Z" }], []];
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope },
        { arrivalDate: "2030-08-28" },
        { create: false },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(writesTo("member_camp_years")).toEqual([]);
  });

  it("writes a pair in order as calendar days, which a text compare would have refused", async () => {
    // "2030-10-05" > "2030-10-10" is false as text too; this pins the parsed compare on a month change.
    calls.selectResults = [[{ departureDate: "2030-10-01", updatedAt: "2030-06-01T00:00:00Z" }], []];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { arrivalDate: "2030-09-30" },
      { create: false },
    );
    expect(writesTo("member_camp_years")[0]?.conflictSet).toMatchObject({ arrivalDate: "2030-09-30" });
  });

  it("writes member_camp_years and mirrors to the single mapped main event", async () => {
    calls.selectResults = [[], [{ eventId: EVENT_A }], [{ status: "published" }], participationRow(), []];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending", isBuildWeek: true },
      { create: false },
    );
    expect(writesTo("member_camp_years")[0]?.values).toMatchObject({
      userId: PROFILE,
      year: 2030,
      orgId: ORG,
      attendanceResponse: "attending",
      isBuildWeek: true,
    });
    expect(writesTo("event_participations")[0]?.values).toEqual({ attendanceResponse: "attending" });
    expect(writesTo("camp_participation_details")[0]?.values).toMatchObject({ eventId: EVENT_A, isBuildCrew: true });
    expect(result).toEqual({
      annualYear: 2030,
      event: { status: "written", eventId: EVENT_A, participationId: PARTICIPATION, created: false },
    });
  });

  it("leaves an existing annual row untouched for an empty write, so its updated_at stays", async () => {
    calls.selectResults = [[{ isBuildWeek: false, updatedAt: "2030-06-01T00:00:00.000Z" }]];
    const result = await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, {}, { create: false });
    expect(calls.writes).toEqual([]);
    expect(result).toEqual({ annualYear: null, event: { status: "skipped", reason: "no_event_fields" } });
  });

  it("returns the locked annual row as the pre-edit values, without its updated_at (capturePreEdit)", async () => {
    calls.selectResults = [[{ attendanceResponse: "undecided", updatedAt: "2030-06-01T00:00:00.000Z" }]];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      {},
      { create: false, capturePreEdit: true },
    );
    expect(result.preEdit).toEqual({ attendanceResponse: "undecided" });
    expect(calls.selects).toHaveLength(2);
  });

  it("still creates a missing annual row for an empty write", async () => {
    calls.selectResults = [[]];
    const result = await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, {}, { create: false });
    expect(calls.writes.map((write) => write.table)).toEqual(["member_camp_years"]);
    expect(result.annualYear).toBe(2030);
  });

  it("locks and scopes the annual row lookup by org, member and year", async () => {
    calls.selectResults = [[], []];
    await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, { ticketNotes: "x" }, { create: false });
    expect(calls.selects[1]?.table).toBe("member_camp_years");
    expect(render(calls.selects[1]?.where).params).toEqual([ORG, PROFILE, 2030]);
    // The member-year lock, then the legacy-mirror flag right before the annual write (playa-0i3qp.11.5.10).
    expect(calls.executes.map((lock) => lock.afterSelects)).toEqual([1, 3]);
    expect(render(calls.executes[0]?.query).params).toEqual([`participation:${ORG}:${PROFILE}:2030`]);
    expect(render(calls.executes[1]?.query).params).toEqual(["playaos.legacy_mirror"]);
  });

  it("writes only the annual row and reports no mirror when two events map to the year", async () => {
    calls.selectResults = [[], [{ eventId: EVENT_A }, { eventId: EVENT_B }]];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: "approved" },
    );
    expect(calls.writes.map((write) => write.table)).toEqual(["member_camp_years"]);
    expect(result).toEqual({ annualYear: 2030, event: { status: "skipped", reason: "ambiguous_main_event" } });
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      event: "participation_mirror_skipped",
      reason: "ambiguous_main_event",
      orgId: ORG,
      profileId: PROFILE,
      year: 2030,
    });
  });

  it("writes only the annual row and logs when the main event is archived", async () => {
    calls.selectResults = [[], [{ eventId: EVENT_A }], [{ status: "archived" }]];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: "approved" },
    );
    expect(calls.writes.map((write) => write.table)).toEqual(["member_camp_years"]);
    expect(calls.rowLocks.map((lock) => lock.lock)).toContain("events:share");
    expect(result).toEqual({
      annualYear: 2030,
      event: { status: "skipped", reason: "archived_main_event", eventId: EVENT_A },
    });
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      event: "participation_mirror_skipped",
      reason: "archived_main_event",
      orgId: ORG,
      profileId: PROFILE,
      year: 2030,
      eventId: EVENT_A,
    });
  });

  it("writes only the annual row and logs when the year has no main event", async () => {
    calls.selectResults = [[], []];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: false },
    );
    expect(calls.writes.map((write) => write.table)).toEqual(["member_camp_years"]);
    expect(result.event).toEqual({ status: "skipped", reason: "no_main_event" });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("creates the main-event participation with create mode, carrying the annual values", async () => {
    const before = { attendanceResponse: "attending", ticketStatus: "have_ticket", updatedAt: "2030-06-01T00:00:00Z" };
    calls.selectResults = [[before], [{ eventId: EVENT_A }], [{ status: "published" }], [], []];
    calls.insertReturning = [participationRow()];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { arrivalDate: "2030-08-24" },
      { create: "pending" },
    );
    const [insert, update] = writesTo("event_participations");
    expect(insert?.values).toMatchObject({ status: "pending", eventId: EVENT_A, profileId: PROFILE });
    expect(update?.values).toEqual({ attendanceResponse: "attending", arrivalDate: "2030-08-24" });
    expect(writesTo("camp_participation_details")[0]?.values).toMatchObject({ ticketStatus: "have_ticket" });
    expect(result.event).toMatchObject({ status: "written", created: true });
  });

  it("never creates the main-event participation with create=false", async () => {
    calls.selectResults = [[], [{ eventId: EVENT_A }], [{ status: "published" }], []];
    const result = await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope },
      { attendanceResponse: "attending" },
      { create: false },
    );
    expect(calls.writes.map((write) => write.table)).toEqual(["member_camp_years"]);
    expect(result.event).toEqual({ status: "skipped", reason: "no_participation", eventId: EVENT_A });
  });

  it("does not carry a negative annual container count into the details check", async () => {
    const before = { containerItemCount: -1, containerService: "full", updatedAt: "2030-06-01T00:00:00Z" };
    calls.selectResults = [[before], [{ eventId: EVENT_A }], [{ status: "published" }], participationRow(), []];
    await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, { ticketNotes: "x" }, { create: false });
    const values = writesTo("camp_participation_details")[0]?.values;
    expect(values).toMatchObject({ containerService: "full", ticketNotes: "x" });
    expect(values).not.toHaveProperty("containerItemCount");
  });

  it("never carries the annual default shelterWizardDone=false over a finished wizard", async () => {
    const before = { shelterWizardDone: false, updatedAt: "2030-06-01T00:00:00Z" };
    const details = { shelterWizardDone: true, updatedAt: "2030-01-01T00:00:00Z" };
    calls.selectResults = [[before], [{ eventId: EVENT_A }], [{ status: "published" }], participationRow(), [details]];
    await writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope }, { ticketNotes: "x" }, { create: false });
    const values = writesTo("camp_participation_details")[0]?.values;
    expect(values).toMatchObject({ ticketNotes: "x" });
    expect(values).not.toHaveProperty("shelterWizardDone");
  });

  it.each([
    ["event", { eventId: EVENT_B }],
    ["year", { year: 2030 }],
  ] as const)("refuses a non-ISO date in the %s scope before taking any lock", async (_label, target) => {
    await expect(
      writeParticipation(
        tx,
        { orgId: ORG, profileId: PROFILE, scope: target },
        { arrivalDate: "2030-9-30", departureDate: "2030-09-01" },
        { create: "approved" },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION", fields: { arrivalDate: "Must be a date (YYYY-MM-DD)" } });
    expect(calls.rowLocks).toEqual([]);
    expect(calls.selects).toEqual([]);
    expect(calls.writes).toEqual([]);
  });

  it("rejects a year outside 2000-2100 before any query", async () => {
    await expect(
      writeParticipation(tx, { orgId: ORG, profileId: PROFILE, scope: { year: 1999 } }, {}, { create: false }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(calls.selects).toEqual([]);
  });
});

describe("writeParticipation lock order (playa-0i3qp.39, playa-0i3qp.40)", () => {
  it("year scope: profile row FOR UPDATE, then the member-year lock, then the annual row", async () => {
    calls.selectResults = [[], []];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { year: 2030 } },
      { ticketNotes: "x" },
      { create: false },
    );
    // The org KEY SHARE first: the annual insert takes it through its foreign key (playa-0i3qp.11.2.33).
    expect(calls.rowLocks.slice(0, 3)).toEqual([
      { lock: "organizations:key share", afterExecutes: 0 },
      { lock: "profiles:update", afterExecutes: 0 },
      { lock: "member_camp_years:update", afterExecutes: 1 },
    ]);
    expect(render(calls.selects[0]?.where).params).toEqual([ORG, PROFILE]);
  });

  it("event scope: profile row FOR UPDATE before the member-year lock and the participation", async () => {
    calls.eventStatus = [[{ status: "published" }]];
    calls.selectResults = [[{ sourceYear: 2030 }], [{ eventId: EVENT_A }], [], participationRow()];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      {},
      { create: false },
    );
    // Registration's order (playa-0i3qp.11.2.33): org KEY SHARE, profile, member year, annual row,
    // then the event FOR SHARE (ADR-132), then the participation. Event first would deadlock against
    // a registration that holds the profile and waits for the event; the org last, against an
    // organizer decision that holds the org and waits for the event.
    expect(calls.rowLocks.map((lock) => lock.lock).slice(0, 5)).toEqual([
      "organizations:key share",
      "profiles:update",
      "member_camp_years:update",
      "events:share",
      "event_participations:update",
    ]);
    expect(calls.rowLocks.slice(0, 2).every((lock) => lock.afterExecutes === 0)).toBe(true);
    expect(calls.rowLocks.slice(2).every((lock) => lock.afterExecutes === 1)).toBe(true);
  });

  it("event scope with no main event: profile row is still locked before the participation", async () => {
    calls.eventStatus = [[{ status: "published" }]];
    calls.selectResults = [[], participationRow()];
    await writeParticipation(
      tx,
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_B } },
      {},
      { create: false },
    );
    expect(calls.executes).toEqual([]);
    expect(calls.rowLocks.slice(0, 3).map((lock) => lock.lock)).toEqual([
      "organizations:key share",
      "profiles:update",
      "events:share",
    ]);
  });
});
