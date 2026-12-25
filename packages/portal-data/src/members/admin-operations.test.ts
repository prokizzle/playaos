import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  lockedRows: [] as Record<string, unknown>[],
  rowLocks: [] as string[],
  lockOrg: vi.fn(),
  checkPlanLimit: vi.fn(),
  updates: [] as { set: Record<string, unknown> }[],
  audits: [] as Record<string, unknown>[],
  executes: [] as unknown[],
  executeResults: [] as unknown[][],
  deletes: vi.fn(),
  lockDelete: vi.fn(),
  campYear: vi.fn(),
  memberCampYear: vi.fn(),
  txProfile: vi.fn(),
  dbProfile: vi.fn(),
  summerRsvp: vi.fn(),
  upsertSummer: vi.fn(),
  cancelSummer: vi.fn(),
  setMeeting: vi.fn(),
  cancelMeeting: vi.fn(),
  createMember: vi.fn(),
  write: vi.fn(),
  release: vi.fn(),
  auditOrder: [] as number[],
  releaseOrder: 0,
  callOrder: 0,
  readEvent: vi.fn(),
  resolveScope: vi.fn(),
}));

vi.mock("@playa-os/db/org-lock", () => ({
  runWithOrgLock: async (orgId: string, fn: (tx: unknown) => unknown) => {
    m.lockOrg(orgId);
    const tx = {
      select: () => {
        // Profiles are awaited straight after FOR UPDATE; the annual row adds LIMIT 1.
        const lockFor = (strength: string) => {
          m.rowLocks.push(strength);
          return Object.assign(Promise.resolve(m.lockedRows), {
            limit: async () => {
              const row = await m.memberCampYear();
              return row ? [row] : [];
            },
          });
        };
        const chain = {
          from: () => chain,
          where: () => chain,
          // A delete awaits the ordered profiles unlocked, after `lockProfilesForDelete`.
          orderBy: () => Object.assign(Promise.resolve(m.lockedRows), { for: lockFor }),
          for: lockFor,
        };
        return chain;
      },
      update: () => ({
        set: (set: Record<string, unknown>) => ({
          where: async () => {
            m.updates.push({ set });
          },
        }),
      }),
      insert: () => ({
        values: async (values: Record<string, unknown>) => {
          m.audits.push(values);
          m.auditOrder.push(++m.callOrder);
        },
      }),
      // drizzle-orm/postgres-js returns rows as a plain array.
      execute: async (query: unknown) => {
        m.executes.push(query);
        return m.executeResults.shift() ?? [];
      },
      delete: () => ({ where: m.deletes }),
      query: {
        campYears: { findFirst: m.campYear },
        profiles: { findFirst: m.txProfile },
      },
    };
    return fn(tx);
  },
}));
vi.mock("@playa-os/db/plan-limits", () => ({ checkPlanLimit: m.checkPlanLimit }));
vi.mock("@playa-os/db/profile-status", () => ({
  isActiveProfileStatus: (status: string) => ["approved", "active"].includes(status),
  isActiveAdminProfileStatus: (status: string) => ["approved", "active"].includes(status),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: m.dbProfile }, summerCampRsvps: { findFirst: m.summerRsvp } } },
}));
vi.mock("../participation/write", () => ({ writeParticipation: m.write }));
vi.mock("../participation/read", () => ({ readEventParticipationFields: m.readEvent }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: m.release }));
vi.mock("../summer-camp/rsvp", () => ({
  upsertSummerCampRsvp: m.upsertSummer,
  cancelSummerCampRsvp: m.cancelSummer,
}));
vi.mock("../meetings/rsvp", () => ({
  setMeetingRsvp: m.setMeeting,
  cancelMeetingRsvp: m.cancelMeeting,
  MeetingRsvpNotParticipantError: class extends Error {},
}));
vi.mock("./admin-import", () => ({ createAdminMember: m.createMember }));
vi.mock("./profile-delete-lock", () => ({ lockProfilesForDelete: m.lockDelete }));
vi.mock("./self-profile", async (original) => ({
  ...(await original<typeof import("./self-profile")>()),
  getMemberSelfProfile: vi.fn(),
}));

const { PROFILE_DELETE_NULLED_COLUMNS, PROFILE_DELETE_REMOVED_ROWS, runAdminMemberOperation } = await import(
  "./admin-operations"
);

const ORG = "11111111-1111-4111-8111-111111111111";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TARGET = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const actor = { orgId: ORG, profileId: ADMIN };
type OperationInput = Parameters<typeof runAdminMemberOperation>[1];
/** The route's resolver: tests prime it per case; the default is the annual active year. */
const runOperation = (input: OperationInput) => runAdminMemberOperation(actor, input, m.resolveScope);
const superAdmin = { id: ADMIN, role: "super_admin", status: "active", adminRoles: ["super_admin"] };
const plainAdmin = { id: ADMIN, role: "admin", status: "active", adminRoles: [] };
const member = (over: Record<string, unknown> = {}) => ({
  id: TARGET,
  role: "member",
  status: "active",
  adminRoles: [],
  playaName: "Old",
  ...over,
});
const dialect = new PgDialect();
const rendered = () => m.executes.map((q) => dialect.sqlToQuery(q as SQL));

beforeEach(() => {
  vi.clearAllMocks();
  m.lockedRows = [superAdmin, member()];
  m.rowLocks = [];
  m.updates = [];
  m.audits = [];
  m.executes = [];
  m.executeResults = [];
  m.checkPlanLimit.mockResolvedValue(undefined);
  m.campYear.mockResolvedValue({ year: 2030 });
  m.memberCampYear.mockResolvedValue({ attendanceResponse: "undecided" });
  m.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ year: year ?? 2030 }));
  m.write.mockResolvedValue({
    annualYear: 2030,
    event: { status: "skipped", reason: "no_main_event" },
    preEdit: { attendanceResponse: "undecided" },
  });
  m.readEvent.mockResolvedValue(null);
  m.dbProfile.mockResolvedValue(superAdmin);
  m.setMeeting.mockResolvedValue(true);
});

describe("authorization", () => {
  it("runs under the camp's org lock and rejects a non-admin or inactive actor", async () => {
    m.lockedRows = [{ ...plainAdmin, status: "inactive" }, member()];
    await expect(runOperation({ action: "role", profileId: TARGET, role: "member" })).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(m.lockOrg).toHaveBeenCalledWith(ORG);
    expect(m.updates).toEqual([]);
  });

  it("reports a target outside the camp as not found", async () => {
    m.lockedRows = [superAdmin];
    await expect(runOperation({ action: "status", profileId: TARGET, status: "inactive" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("only lets a super admin grant admin access", async () => {
    m.lockedRows = [plainAdmin, member()];
    await expect(runOperation({ action: "role", profileId: TARGET, role: "admin" })).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(m.updates).toEqual([]);
  });
});

describe("plan caps", () => {
  it("checks the member cap when a status change starts counting against it", async () => {
    m.lockedRows = [superAdmin, member({ status: "waitlisted" })];
    await runOperation({ action: "status", profileId: TARGET, status: "active" });
    expect(m.checkPlanLimit).toHaveBeenCalledWith(ORG, "members", expect.anything());
    expect(m.updates).toEqual([{ set: { status: "active" } }]);
  });

  it("checks the admin cap when promoting an active member, and skips both for a no-op count change", async () => {
    await runOperation({ action: "role", profileId: TARGET, role: "admin" });
    expect(m.checkPlanLimit).toHaveBeenCalledWith(ORG, "admins", expect.anything());
    expect(m.checkPlanLimit).not.toHaveBeenCalledWith(ORG, "members", expect.anything());

    m.checkPlanLimit.mockClear();
    m.lockedRows = [superAdmin, member({ role: "admin" })];
    await runOperation({ action: "role", profileId: TARGET, role: "super_admin" });
    expect(m.checkPlanLimit).not.toHaveBeenCalled();
  });

  it("does not write when a cap is reached", async () => {
    m.lockedRows = [superAdmin, member({ status: "waitlisted" })];
    m.checkPlanLimit.mockRejectedValue(Object.assign(new Error("Member limit reached"), { code: "PLAN_LIMIT" }));
    await expect(runOperation({ action: "status", profileId: TARGET, status: "active" })).rejects.toThrow(
      "Member limit reached",
    );
    expect(m.updates).toEqual([]);
    expect(m.audits).toEqual([]);
  });

  it("refuses an invalid status transition", async () => {
    await expect(runOperation({ action: "status", profileId: TARGET, status: "pending" })).rejects.toMatchObject({
      code: "validation",
    });
  });
});

describe("audit", () => {
  it("logs only changed fields, snake_cased, against the editing admin", async () => {
    await runOperation({
      action: "profile",
      profileId: TARGET,
      profile: { playaName: "New" },
    });
    expect(m.audits).toEqual([
      { orgId: ORG, profileId: TARGET, editorUserId: ADMIN, changes: { playa_name: { from: "Old", to: "New" } } },
    ]);
  });

  it("writes no audit row when nothing changed", async () => {
    await runOperation({ action: "profile", profileId: TARGET, profile: { playaName: "Old" } });
    expect(m.audits).toEqual([]);
  });

  it("rejects a referrer from another camp or the member themselves", async () => {
    m.txProfile.mockResolvedValueOnce(undefined);
    await expect(
      runOperation({ action: "profile", profileId: TARGET, profile: { referredByUserId: OTHER } }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(m.updates).toEqual([]);
  });
});

describe("year-scoped edits", () => {
  const EVENT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const writeTarget = (scope: unknown) => ({ orgId: ORG, profileId: TARGET, scope });

  it("defaults attendance to the active camp year and audits the year row", async () => {
    await runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "attending" });
    expect(m.resolveScope).toHaveBeenCalledWith({ year: undefined, eventId: undefined });
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      writeTarget({ year: 2030 }),
      { attendanceResponse: "attending" },
      { create: false, capturePreEdit: true, deferSeatRelease: true },
    );
    expect(m.audits[0]?.changes).toEqual({ attendance_response: { from: "undecided", to: "attending" } });
  });

  it("writes through the shared participation writer in the operation's transaction, never creating one", async () => {
    await runOperation({
      action: "bike_interest",
      profileId: TARGET,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
    expect(m.write).toHaveBeenLastCalledWith(
      expect.anything(),
      writeTarget({ year: 2030 }),
      { wantsBikeRental: true, bikeTypePreference: "ebike" },
      { create: false, capturePreEdit: true, deferSeatRelease: true },
    );
  });

  it("audits from the pre-edit values the writer captured under its locks, not a read of its own", async () => {
    // A concurrent writer committed "attending" before the writer's locks: the log must say so.
    m.write.mockResolvedValueOnce({
      annualYear: 2030,
      event: { status: "skipped", reason: "no_main_event" },
      preEdit: { attendanceResponse: "attending" },
    });
    await runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "not_attending" });
    expect(m.audits[0]?.changes).toEqual({ attendance_response: { from: "attending", to: "not_attending" } });
    expect(m.memberCampYear).not.toHaveBeenCalled();
    expect(m.readEvent).not.toHaveBeenCalled();
  });

  it("resolves the scope after an unlocked admin check and before taking the org lock", async () => {
    // The resolver reads through the global pool; inside runWithOrgLock it would hold a second
    // connection per request and can exhaust the 3-connection pool.
    await runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "attending" });
    const resolved = m.resolveScope.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY;
    expect(m.dbProfile.mock.invocationCallOrder[0]).toBeLessThan(resolved);
    expect(resolved).toBeLessThan(m.lockOrg.mock.invocationCallOrder[0] ?? 0);
  });

  it("never resolves a scope for a non-admin", async () => {
    m.dbProfile.mockResolvedValueOnce({ ...plainAdmin, status: "inactive" });
    await expect(
      runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "attending", eventId: EVENT }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(m.resolveScope).not.toHaveBeenCalled();
    expect(m.lockOrg).not.toHaveBeenCalled();
  });

  it("rejects an explicit annual year that has no camp year row", async () => {
    m.campYear.mockResolvedValueOnce(undefined);
    await expect(
      runOperation({
        action: "bike_interest",
        profileId: TARGET,
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        year: 2019,
      }),
    ).rejects.toThrow("Camp year 2019 not found");
    expect(m.write).not.toHaveBeenCalled();
  });

  it("stops before any write when the resolver rejects the scope", async () => {
    m.resolveScope.mockRejectedValueOnce(new Error("EVENT_REQUIRED"));
    await expect(
      runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: null, year: 2030 }),
    ).rejects.toThrow("EVENT_REQUIRED");
    expect(m.write).not.toHaveBeenCalled();
    expect(m.audits).toHaveLength(0);
  });

  it("clears the bike type when the member does not want a rental", async () => {
    await runOperation({
      action: "bike_interest",
      profileId: TARGET,
      wantsBikeRental: false,
      bikeTypePreference: "ebike",
    });
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      writeTarget({ year: 2030 }),
      { wantsBikeRental: false, bikeTypePreference: null },
      { create: false, capturePreEdit: true, deferSeatRelease: true },
    );
  });

  describe("event scope (ADR-132)", () => {
    beforeEach(() => {
      m.resolveScope.mockResolvedValue({ eventId: EVENT });
      m.write.mockResolvedValue({
        annualYear: null,
        event: { status: "written", eventId: EVENT, participationId: "participation-1", created: false },
        preEdit: { attendanceResponse: "undecided", arrivalDate: "2030-08-24" },
      });
    });

    it("writes the event's participation and audits its prior values under annual names", async () => {
      await runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "attending", eventId: EVENT });
      expect(m.resolveScope).toHaveBeenCalledWith({ year: undefined, eventId: EVENT });
      expect(m.write).toHaveBeenCalledWith(
        expect.anything(),
        writeTarget({ eventId: EVENT }),
        { attendanceResponse: "attending" },
        { create: false, capturePreEdit: true, deferSeatRelease: true },
      );
      expect(m.audits[0]?.changes).toEqual({ attendance_response: { from: "undecided", to: "attending" } });
    });

    it("releases the member's seats after the edit log, so its foreign keys are checked first", async () => {
      m.auditOrder.length = 0;
      m.release.mockImplementation(async () => {
        m.releaseOrder = ++m.callOrder;
      });
      await runOperation({
        action: "attendance",
        profileId: TARGET,
        attendanceResponse: "not_attending",
        eventId: EVENT,
      });
      expect(m.release).toHaveBeenCalledWith(expect.anything(), { orgId: ORG, eventId: EVENT, profileId: TARGET });
      expect(m.auditOrder.length).toBeGreaterThan(0);
      expect(m.releaseOrder).toBeGreaterThan(Math.max(...m.auditOrder));
    });

    it("does not check camp_years for an event", async () => {
      m.campYear.mockResolvedValue(undefined);
      await runOperation({
        action: "profile",
        profileId: TARGET,
        campYear: { arrivalDate: "2030-08-25" },
        eventId: EVENT,
      });
      expect(m.write).toHaveBeenCalledWith(
        expect.anything(),
        writeTarget({ eventId: EVENT }),
        { arrivalDate: "2030-08-25" },
        { create: false, capturePreEdit: true, deferSeatRelease: true },
      );
    });

    it("rejects an edit for a member with no participation in the event, without auditing", async () => {
      m.write.mockResolvedValue({
        annualYear: null,
        event: { status: "skipped", reason: "no_participation", eventId: EVENT },
      });
      await expect(
        runOperation({ action: "attendance", profileId: TARGET, attendanceResponse: "attending", eventId: EVENT }),
      ).rejects.toMatchObject({
        code: "participation_not_found",
        message: "Member has no participation in this event",
      });
      expect(m.audits).toHaveLength(0);
    });

    it("rejects a field with no event column instead of dropping it", async () => {
      const unmapped = { action: "profile", profileId: TARGET, campYear: { legacyOnly: true }, eventId: EVENT };
      // Bypass the strict schema the way a future annual-only field would reach the guard.
      const schema = await import("./admin-operations-schema");
      const parse = vi.spyOn(schema.adminMemberOperationSchema, "parse").mockReturnValueOnce(unmapped as never);
      await expect(runOperation(unmapped as never)).rejects.toMatchObject({
        code: "validation",
        message: expect.stringContaining("legacyOnly"),
      });
      expect(m.write).not.toHaveBeenCalled();
      parse.mockRestore();
    });
  });
});

describe("delete", () => {
  it("clears every restricting FK, removes owned rows and deletes only the camp profile", async () => {
    await runOperation({ action: "delete", profileId: TARGET });
    const queries = rendered();
    // Booking-history check, then one statement per nulled column and removed table.
    expect(queries).toHaveLength(1 + PROFILE_DELETE_NULLED_COLUMNS.length + PROFILE_DELETE_REMOVED_ROWS.length);
    expect(queries[0]?.params).toEqual([ORG, ORG, TARGET]);
    for (const [table, column] of PROFILE_DELETE_NULLED_COLUMNS)
      expect(queries).toContainEqual({
        sql: `update "${table}" set "${column}" = null where org_id = $1 and "${column}" = $2`,
        params: [ORG, TARGET],
        typings: expect.anything(),
      });
    for (const [table, column] of PROFILE_DELETE_REMOVED_ROWS)
      expect(queries.map((q) => q.sql)).toContain(`delete from "${table}" where org_id = $1 and "${column}" = $2`);
    expect(queries.map((q) => q.sql).join("\n")).toContain('"refund_events" set "linked_by" = null');
    expect(m.deletes).toHaveBeenCalledTimes(1);
    // The target, its referees and the acting admin go through the shared delete lock; the pair
    // read after it takes no second row lock.
    expect(m.lockDelete).toHaveBeenCalledWith(expect.anything(), ORG, [TARGET], { alsoLock: [ADMIN] });
    expect(m.rowLocks).toEqual([]);
  });

  it("answers a referral that appeared while locking as a conflict, without deleting", async () => {
    const { ConflictError } = await import("@playa-os/portal-infra/errors/errors");
    m.lockDelete.mockRejectedValueOnce(new ConflictError("A member was referred by this profile"));

    await expect(runOperation({ action: "delete", profileId: TARGET })).rejects.toMatchObject({
      code: "conflict",
      message: "A member was referred by this profile",
    });
    expect(m.deletes).not.toHaveBeenCalled();
  });

  it("refuses to delete an interviewer with booking history, or the acting admin", async () => {
    m.executeResults = [[{ id: "booking-1" }]];
    await expect(runOperation({ action: "delete", profileId: TARGET })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(m.deletes).not.toHaveBeenCalled();
    expect(m.executes).toHaveLength(1);

    m.lockedRows = [superAdmin];
    m.lockDelete.mockClear();
    await expect(runOperation({ action: "delete", profileId: ADMIN })).rejects.toMatchObject({
      code: "validation",
    });
    expect(m.deletes).not.toHaveBeenCalled();
    expect(m.lockDelete).not.toHaveBeenCalled();
  });
});

describe("RSVP operations", () => {
  const EVENT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const MEETING = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const OPTION = "ffffffff-ffff-4fff-8fff-ffffffffffff";

  it("records a summer RSVP for a member of the camp", async () => {
    m.dbProfile.mockResolvedValueOnce(superAdmin).mockResolvedValueOnce({ id: TARGET });
    const input = {
      action: "summer_rsvp" as const,
      profileId: TARGET,
      eventId: EVENT,
      nightsAttending: ["2030-07-01"],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: null,
    };
    await expect(runOperation(input)).resolves.toEqual({ profileId: TARGET, success: true });
    expect(m.upsertSummer).toHaveBeenCalledWith({ ...input, orgId: ORG });
    expect(m.lockOrg).not.toHaveBeenCalled();
  });

  it("refuses an RSVP for a member outside the camp or by a non-admin", async () => {
    m.dbProfile.mockResolvedValueOnce(superAdmin).mockResolvedValueOnce(undefined);
    await expect(
      runOperation({ action: "meeting_cancel", profileId: TARGET, meetingId: MEETING }),
    ).rejects.toMatchObject({ code: "not_found" });
    m.dbProfile.mockResolvedValueOnce({ ...plainAdmin, role: "member" });
    await expect(
      runOperation({ action: "meeting_cancel", profileId: TARGET, meetingId: MEETING }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(m.cancelMeeting).not.toHaveBeenCalled();
  });

  it("reports an unknown meeting option as not found", async () => {
    m.dbProfile.mockResolvedValueOnce(superAdmin).mockResolvedValueOnce({ id: TARGET });
    m.setMeeting.mockResolvedValueOnce(false);
    await expect(
      runOperation({
        action: "meeting_rsvp",
        profileId: TARGET,
        meetingId: MEETING,
        dateOptionId: OPTION,
      }),
    ).rejects.toThrow("Meeting option not found");
  });

  it("cancels a summer RSVP only within the camp, for the RSVP's own member", async () => {
    m.summerRsvp.mockResolvedValueOnce({ userId: TARGET, eventId: EVENT });
    await expect(runOperation({ action: "summer_cancel", rsvpId: OPTION })).resolves.toEqual({
      profileId: TARGET,
      success: true,
    });
    expect(m.cancelSummer).toHaveBeenCalledWith({ orgId: ORG, profileId: TARGET, eventId: EVENT });

    m.summerRsvp.mockResolvedValueOnce(undefined);
    await expect(runOperation({ action: "summer_cancel", rsvpId: OPTION })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
