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
  campYear: vi.fn(),
  memberCampYear: vi.fn(),
  txProfile: vi.fn(),
  upsertCampYear: vi.fn(),
  dbProfile: vi.fn(),
  summerRsvp: vi.fn(),
  upsertSummer: vi.fn(),
  cancelSummer: vi.fn(),
  setMeeting: vi.fn(),
  cancelMeeting: vi.fn(),
  createMember: vi.fn(),
  syncMainEvent: vi.fn(),
  lockMemberYear: vi.fn(),
}));

vi.mock("@playa-os/db/plan-limits", () => ({
  runWithOrgLock: async (orgId: string, fn: (tx: unknown) => unknown) => {
    m.lockOrg(orgId);
    const tx = {
      select: () => {
        const chain = {
          from: () => chain,
          where: () => chain,
          orderBy: () => chain,
          // Profiles are awaited straight after FOR UPDATE; the annual row adds LIMIT 1.
          for: (strength: string) => {
            m.rowLocks.push(strength);
            return Object.assign(Promise.resolve(m.lockedRows), {
              limit: async () => {
                const row = await m.memberCampYear();
                return row ? [row] : [];
              },
            });
          },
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
  checkPlanLimit: m.checkPlanLimit,
  statusCountsAgainstMemberCap: (status: string) => ["approved", "active"].includes(status),
  statusCountsAgainstAdminCap: (status: string) => ["approved", "active"].includes(status),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: m.dbProfile }, summerCampRsvps: { findFirst: m.summerRsvp } } },
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: m.upsertCampYear }));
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
vi.mock("./main-event-sync", () => ({
  syncMainEventParticipation: m.syncMainEvent,
  lockAnnualYearRow: (_tx: unknown, ...args: unknown[]) => m.memberCampYear(...args),
}));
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
  m.dbProfile.mockResolvedValue(superAdmin);
  m.setMeeting.mockResolvedValue(true);
});

describe("authorization", () => {
  it("runs under the camp's org lock and rejects a non-admin or inactive actor", async () => {
    m.lockedRows = [{ ...plainAdmin, status: "inactive" }, member()];
    await expect(
      runAdminMemberOperation(actor, { action: "role", profileId: TARGET, role: "member" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(m.lockOrg).toHaveBeenCalledWith(ORG);
    expect(m.updates).toEqual([]);
  });

  it("reports a target outside the camp as not found", async () => {
    m.lockedRows = [superAdmin];
    await expect(
      runAdminMemberOperation(actor, { action: "status", profileId: TARGET, status: "inactive" }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("only lets a super admin grant admin access", async () => {
    m.lockedRows = [plainAdmin, member()];
    await expect(
      runAdminMemberOperation(actor, { action: "role", profileId: TARGET, role: "admin" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(m.updates).toEqual([]);
  });
});

describe("plan caps", () => {
  it("checks the member cap when a status change starts counting against it", async () => {
    m.lockedRows = [superAdmin, member({ status: "waitlisted" })];
    await runAdminMemberOperation(actor, { action: "status", profileId: TARGET, status: "active" });
    expect(m.checkPlanLimit).toHaveBeenCalledWith(ORG, "members", expect.anything());
    expect(m.updates).toEqual([{ set: { status: "active" } }]);
  });

  it("checks the admin cap when promoting an active member, and skips both for a no-op count change", async () => {
    await runAdminMemberOperation(actor, { action: "role", profileId: TARGET, role: "admin" });
    expect(m.checkPlanLimit).toHaveBeenCalledWith(ORG, "admins", expect.anything());
    expect(m.checkPlanLimit).not.toHaveBeenCalledWith(ORG, "members", expect.anything());

    m.checkPlanLimit.mockClear();
    m.lockedRows = [superAdmin, member({ role: "admin" })];
    await runAdminMemberOperation(actor, { action: "role", profileId: TARGET, role: "super_admin" });
    expect(m.checkPlanLimit).not.toHaveBeenCalled();
  });

  it("does not write when a cap is reached", async () => {
    m.lockedRows = [superAdmin, member({ status: "waitlisted" })];
    m.checkPlanLimit.mockRejectedValue(Object.assign(new Error("Member limit reached"), { code: "PLAN_LIMIT" }));
    await expect(
      runAdminMemberOperation(actor, { action: "status", profileId: TARGET, status: "active" }),
    ).rejects.toThrow("Member limit reached");
    expect(m.updates).toEqual([]);
    expect(m.audits).toEqual([]);
  });

  it("refuses an invalid status transition", async () => {
    await expect(
      runAdminMemberOperation(actor, { action: "status", profileId: TARGET, status: "pending" }),
    ).rejects.toMatchObject({ code: "validation" });
  });
});

describe("audit", () => {
  it("logs only changed fields, snake_cased, against the editing admin", async () => {
    await runAdminMemberOperation(actor, {
      action: "profile",
      profileId: TARGET,
      profile: { playaName: "New" },
    });
    expect(m.audits).toEqual([
      { orgId: ORG, profileId: TARGET, editorUserId: ADMIN, changes: { playa_name: { from: "Old", to: "New" } } },
    ]);
  });

  it("writes no audit row when nothing changed", async () => {
    await runAdminMemberOperation(actor, { action: "profile", profileId: TARGET, profile: { playaName: "Old" } });
    expect(m.audits).toEqual([]);
  });

  it("rejects a referrer from another camp or the member themselves", async () => {
    m.txProfile.mockResolvedValueOnce(undefined);
    await expect(
      runAdminMemberOperation(actor, { action: "profile", profileId: TARGET, profile: { referredByUserId: OTHER } }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(m.updates).toEqual([]);
  });
});

describe("year-scoped edits", () => {
  it("defaults attendance to the active camp year and audits the year row", async () => {
    await runAdminMemberOperation(actor, { action: "attendance", profileId: TARGET, attendanceResponse: "attending" });
    expect(m.upsertCampYear).toHaveBeenCalledWith(
      TARGET,
      2030,
      ORG,
      { attendanceResponse: "attending" },
      expect.anything(),
    );
    expect(m.audits[0]?.changes).toEqual({ attendance_response: { from: "undecided", to: "attending" } });
  });

  it("mirrors the year patch onto the year's main event in the same transaction (playa-0i3qp.24)", async () => {
    await runAdminMemberOperation(actor, {
      action: "attendance",
      profileId: TARGET,
      attendanceResponse: "not_attending",
    });
    expect(m.syncMainEvent).toHaveBeenCalledWith(
      expect.anything(),
      ORG,
      TARGET,
      2030,
      { attendanceResponse: "not_attending" },
      await m.memberCampYear.mock.results[0]?.value,
    );
    const [txArg] = m.syncMainEvent.mock.calls[0] ?? [];
    expect(m.upsertCampYear.mock.calls[0]?.[4]).toBe(txArg);
    // lockAnnualYearRow takes the member-year advisory lock, then reads the pre-edit row FOR UPDATE,
    // before the annual write (main-event-sync.test.ts covers the lock itself).
    expect(m.memberCampYear).toHaveBeenCalledWith(ORG, TARGET, 2030);
    expect(m.memberCampYear.mock.invocationCallOrder[0]).toBeLessThan(
      m.upsertCampYear.mock.invocationCallOrder[0] ?? 0,
    );
    await runAdminMemberOperation(actor, {
      action: "bike_interest",
      profileId: TARGET,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
    });
    expect(m.syncMainEvent).toHaveBeenLastCalledWith(
      expect.anything(),
      ORG,
      TARGET,
      2030,
      { wantsBikeRental: true, bikeTypePreference: "ebike" },
      expect.anything(),
    );
  });

  it("rejects an explicit year that has no camp year row, and a camp with no active year", async () => {
    m.campYear.mockResolvedValueOnce(undefined);
    await expect(
      runAdminMemberOperation(actor, {
        action: "bike_interest",
        profileId: TARGET,
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        year: 2019,
      }),
    ).rejects.toThrow("Camp year 2019 not found");
    m.campYear.mockResolvedValueOnce(undefined);
    await expect(
      runAdminMemberOperation(actor, { action: "attendance", profileId: TARGET, attendanceResponse: null }),
    ).rejects.toThrow("No active camp year");
    expect(m.upsertCampYear).not.toHaveBeenCalled();
    expect(m.syncMainEvent).not.toHaveBeenCalled();
  });

  it("clears the bike type when the member does not want a rental", async () => {
    await runAdminMemberOperation(actor, {
      action: "bike_interest",
      profileId: TARGET,
      wantsBikeRental: false,
      bikeTypePreference: "ebike",
    });
    expect(m.upsertCampYear).toHaveBeenCalledWith(
      TARGET,
      2030,
      ORG,
      { wantsBikeRental: false, bikeTypePreference: null },
      expect.anything(),
    );
  });
});

describe("delete", () => {
  it("clears every restricting FK, removes owned rows and deletes only the camp profile", async () => {
    await runAdminMemberOperation(actor, { action: "delete", profileId: TARGET });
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
  });

  it("refuses to delete an interviewer with booking history, or the acting admin", async () => {
    m.executeResults = [[{ id: "booking-1" }]];
    await expect(runAdminMemberOperation(actor, { action: "delete", profileId: TARGET })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(m.deletes).not.toHaveBeenCalled();
    expect(m.executes).toHaveLength(1);

    m.lockedRows = [superAdmin];
    await expect(runAdminMemberOperation(actor, { action: "delete", profileId: ADMIN })).rejects.toMatchObject({
      code: "validation",
    });
    expect(m.deletes).not.toHaveBeenCalled();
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
    await expect(runAdminMemberOperation(actor, input)).resolves.toEqual({ profileId: TARGET, success: true });
    expect(m.upsertSummer).toHaveBeenCalledWith({ ...input, orgId: ORG });
    expect(m.lockOrg).not.toHaveBeenCalled();
  });

  it("refuses an RSVP for a member outside the camp or by a non-admin", async () => {
    m.dbProfile.mockResolvedValueOnce(superAdmin).mockResolvedValueOnce(undefined);
    await expect(
      runAdminMemberOperation(actor, { action: "meeting_cancel", profileId: TARGET, meetingId: MEETING }),
    ).rejects.toMatchObject({ code: "not_found" });
    m.dbProfile.mockResolvedValueOnce({ ...plainAdmin, role: "member" });
    await expect(
      runAdminMemberOperation(actor, { action: "meeting_cancel", profileId: TARGET, meetingId: MEETING }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(m.cancelMeeting).not.toHaveBeenCalled();
  });

  it("reports an unknown meeting option as not found", async () => {
    m.dbProfile.mockResolvedValueOnce(superAdmin).mockResolvedValueOnce({ id: TARGET });
    m.setMeeting.mockResolvedValueOnce(false);
    await expect(
      runAdminMemberOperation(actor, {
        action: "meeting_rsvp",
        profileId: TARGET,
        meetingId: MEETING,
        dateOptionId: OPTION,
      }),
    ).rejects.toThrow("Meeting option not found");
  });

  it("cancels a summer RSVP only within the camp, for the RSVP's own member", async () => {
    m.summerRsvp.mockResolvedValueOnce({ userId: TARGET, eventId: EVENT });
    await expect(runAdminMemberOperation(actor, { action: "summer_cancel", rsvpId: OPTION })).resolves.toEqual({
      profileId: TARGET,
      success: true,
    });
    expect(m.cancelSummer).toHaveBeenCalledWith({ orgId: ORG, profileId: TARGET, eventId: EVENT });

    m.summerRsvp.mockResolvedValueOnce(undefined);
    await expect(runAdminMemberOperation(actor, { action: "summer_cancel", rsvpId: OPTION })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
