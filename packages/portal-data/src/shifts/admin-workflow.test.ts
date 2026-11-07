import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  shift: vi.fn(),
  profile: vi.fn(),
  shelter: vi.fn(),
  org: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  values: vi.fn(),
  returning: vi.fn(),
  email: vi.fn(),
  push: vi.fn(),
  active: vi.fn(),
  props: vi.fn(),
  update: vi.fn(),
  event: vi.fn(),
  publishWhere: vi.fn(),
  lock: vi.fn(),
  overAssign: vi.fn(),
}));
vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  lockShiftForSignup: m.lock,
}));
vi.mock("./over-assign", () => ({ logShiftOverAssign: m.overAssign }));
vi.mock("@playa-os/db/client", () => {
  const db = {
    query: {
      shifts: { findFirst: m.shift },
      profiles: { findFirst: m.profile },
      shelters: { findFirst: m.shelter },
      organizations: { findFirst: m.org },
      events: { findFirst: m.event },
    },
    select: m.select,
    insert: () => ({ values: m.values }),
    update: m.update,
  };
  return { dbAdmin: { ...db, transaction: async (fn: (tx: unknown) => unknown) => fn(db) } };
});
vi.mock("../email/client", () => ({ sendBulkEmails: m.email }));
vi.mock("../email/email-content", () => ({ getEmailSendProps: m.props }));
vi.mock("../email/templates/shift-assignment-notification", () => ({ ShiftAssignmentNotificationEmail: () => null }));
vi.mock("../notifications/push", () => ({ sendPush: m.push }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.active }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
const { runShiftAdminWorkflow } = await import("./admin-workflow");
beforeEach(() => {
  vi.resetAllMocks();
  m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030 });
  m.profile.mockResolvedValue({ id: "member" });
  m.shelter.mockResolvedValue({ id: "shelter" });
  m.values.mockReturnValue({ onConflictDoNothing: () => ({ returning: m.returning }) });
  m.returning.mockResolvedValue([{ userId: "member" }]);
  const chain = { from: () => chain, innerJoin: () => chain, where: m.where };
  m.select.mockReturnValue(chain);
  m.where.mockResolvedValue([]);
  m.org.mockResolvedValue(undefined);
  m.publishWhere.mockResolvedValue(undefined);
  m.update.mockReturnValue({ set: () => ({ where: m.publishWhere }) });
  m.lock.mockImplementation(async (_tx: unknown, _orgId: string, shiftId: string) => ({
    shift: { id: shiftId, event_id: null, shift_date: "2030-08-28", start_time: null, max_slots: 2, year: 2030 },
    participations: new Map(),
    eventTimeZone: null,
  }));
});
it("rejects missing shift before writes", async () => {
  m.shift.mockResolvedValue(undefined);
  await expect(
    runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "foreign", memberId: "member" }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(m.values).not.toHaveBeenCalled();
});
it("enforces attendance before insertion", async () => {
  m.where.mockResolvedValue([{ userId: "member", arrivalDate: "2030-08-29", departureDate: "2030-09-01" }]);
  await expect(
    runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.values).not.toHaveBeenCalled();
});
it("records force override and actor, preserving success after notification failure", async () => {
  m.org.mockRejectedValue(new Error("mail unavailable"));
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "member",
      forceAssign: true,
    }),
  ).resolves.toEqual({ assignedCount: 1, skippedCount: 0 });
  expect(m.values).toHaveBeenCalledWith([
    {
      orgId: "org",
      shiftId: "shift",
      userId: "member",
      signedUpByUserId: "actor",
      status: "confirmed",
      forceAssigned: true,
    },
  ]);
});
it("force does not bypass member lookup", async () => {
  m.profile.mockResolvedValue(undefined);
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "foreign",
      forceAssign: true,
    }),
  ).rejects.toMatchObject({ code: "not_found" });
});
it("duplicate does not send again", async () => {
  m.returning.mockResolvedValue([]);
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "member",
      forceAssign: true,
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.email).not.toHaveBeenCalled();
});
it("requires active data year for publish", async () => {
  m.active.mockResolvedValue(null);
  await expect(runShiftAdminWorkflow("org", "actor", { action: "publish" })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(m.update).not.toHaveBeenCalled();
});
it("publishes ICS and reports delivery failure", async () => {
  m.active.mockResolvedValue({ year: 2030 });
  m.org.mockResolvedValue({ id: "org", slug: "waffles", name: "Waffles" });
  m.where.mockResolvedValue([
    {
      shiftId: "shift",
      shiftDate: "2030-08-28",
      startTime: "09:00",
      endTime: "11:00",
      typeName: "Waffle",
      memberId: "member",
      email: "m@example.com",
      name: "Member",
      role: "volunteer",
    },
  ]);
  m.props.mockResolvedValue({ subject: "Assignments", baseContent: {}, templateContent: {} });
  m.email.mockRejectedValue(new Error("provider unavailable"));
  await expect(runShiftAdminWorkflow("org", "actor", { action: "publish" })).resolves.toEqual({
    notificationsSent: 0,
    notificationsFailed: 1,
    totalMembers: 1,
  });
  expect(m.email).toHaveBeenCalledWith(
    [expect.objectContaining({ attachments: [expect.objectContaining({ filename: "shifts.ics" })] })],
    "shift_assignment_notification",
    "org",
  );
});

describe("event scope (ADR-132)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const assignment = {
    shiftId: "shift",
    shiftDate: "2030-08-28",
    startTime: "09:00",
    endTime: "11:00",
    typeName: "Waffle",
    memberId: "member",
    email: "m@example.com",
    name: "Member",
    role: "volunteer",
  };
  const query = (where: unknown) => new PgDialect().sqlToQuery(where as Parameters<PgDialect["sqlToQuery"]>[0]);
  beforeEach(() => {
    m.org.mockResolvedValue({ id: "org", slug: "waffles", name: "Waffles" });
    m.props.mockResolvedValue({ subject: "Assignments", baseContent: {}, templateContent: {} });
    m.email.mockResolvedValue({ succeeded: 1, failed: 0, total: 1 });
  });

  it("publishes and notifies only the scoped event, named in the subject", async () => {
    m.event.mockResolvedValue({ name: "Burn 2030" });
    m.where.mockResolvedValue([assignment]);
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "publish" }, { year: 2030, eventId: EVENT_A }),
    ).resolves.toEqual({ notificationsSent: 1, notificationsFailed: 0, totalMembers: 1 });
    expect(m.active).not.toHaveBeenCalled();
    const read = query(m.where.mock.calls[0][0]);
    expect(read.params).toContain(EVENT_A);
    expect(read.params).not.toContain(EVENT_B);
    const published = query(m.publishWhere.mock.calls[0][0]);
    expect(published.params).toEqual(["org", EVENT_A]);
    expect(m.props).toHaveBeenCalledWith(
      "shift_assignment_notification",
      expect.anything(),
      expect.objectContaining({ defaultSubject: "Your Shift Assignments for Burn 2030" }),
    );
  });
  it("publishes the annual path as the year's untagged shifts only", async () => {
    m.where.mockResolvedValue([assignment]);
    await runShiftAdminWorkflow("org", "actor", { action: "publish" }, { year: 2030 });
    const published = query(m.publishWhere.mock.calls[0][0]);
    expect(published.params).toEqual(["org", 2030]);
    expect(published.sql).toContain('"event_id" is null');
    expect(m.event).not.toHaveBeenCalled();
  });
  it("rejects a non-participant member on an event shift without writing", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where.mockResolvedValue([]);
    await expect(
      runShiftAdminWorkflow("org", "actor", {
        action: "assign_member",
        shiftId: "shift",
        memberId: "member",
        forceAssign: true,
      }),
    ).rejects.toMatchObject({ code: "not_participant" });
    expect(m.values).not.toHaveBeenCalled();
    expect(query(m.where.mock.calls[0][0]).params).toEqual(["org", EVENT_A, "member"]);
  });
  it("treats a declined participation as non-participation", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where.mockResolvedValue([
      {
        userId: "member",
        status: "confirmed",
        attendanceResponse: "not_attending",
        arrivalDate: null,
        departureDate: null,
      },
    ]);
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
    ).rejects.toMatchObject({ code: "not_participant" });
  });
  it("checks event participation dates, not camp-year rows", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where.mockResolvedValue([
      {
        userId: "member",
        status: "confirmed",
        attendanceResponse: "attending",
        arrivalDate: "2030-08-29",
        departureDate: null,
      },
    ]);
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(m.values).not.toHaveBeenCalled();
  });
  it("assigns a shelter's participants and skips its non-participants", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where
      .mockResolvedValueOnce([{ id: "member" }, { id: "guest" }])
      .mockResolvedValueOnce([
        { userId: "member", status: "confirmed", attendanceResponse: null, arrivalDate: null, departureDate: null },
        { userId: "guest", status: "pending", attendanceResponse: null, arrivalDate: null, departureDate: null },
      ])
      .mockResolvedValue([]);
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "assign_shelter", shiftId: "shift", shelterId: "shelter" }),
    ).resolves.toEqual({ assignedCount: 1, skippedCount: 1 });
    expect(m.values).toHaveBeenCalledWith([expect.objectContaining({ userId: "member" })]);
    const notify = query(m.where.mock.calls[2][0]);
    expect(notify.params).toContain(EVENT_A);
  });
  it("skips a shelter of non-participants without inserting", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where.mockResolvedValueOnce([{ id: "guest" }]).mockResolvedValueOnce([]);
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "assign_shelter", shiftId: "shift", shelterId: "shelter" }),
    ).resolves.toEqual({ assignedCount: 0, skippedCount: 1 });
    expect(m.values).not.toHaveBeenCalled();
  });
  it("maps a participation FK race at insert to not_participant", async () => {
    m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
    m.where.mockResolvedValue([
      { userId: "member", status: "confirmed", attendanceResponse: null, arrivalDate: null, departureDate: null },
    ]);
    m.returning.mockRejectedValue(
      Object.assign(new Error("query failed"), {
        cause: { code: "23503", constraint_name: "shift_signups_participation_same_event_fkey" },
      }),
    );
    await expect(
      runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
    ).rejects.toMatchObject({ code: "not_participant" });
  });

  describe("shelter and year scope", () => {
    type Where = Parameters<PgDialect["sqlToQuery"]>[0];
    const occupants = [
      { id: "member", eventId: EVENT_A as string | null },
      { id: "other", eventId: EVENT_B as string | null },
      { id: "annual", eventId: null as string | null },
    ];
    /** Fake the shelter-occupant read: keep only rows the query's own event filter admits. */
    function occupantRows(where: unknown) {
      const { sql, params } = query(where);
      return occupants.filter((row) => {
        if (row.eventId === null) return !params.includes(EVENT_A) && !params.includes(EVENT_B);
        if (sql.includes('"shelter_assignments"."event_id" is null')) return false;
        return params.includes(row.eventId) || !sql.includes('"shelter_assignments"."event_id"');
      });
    }

    it("lets a shelter from another event contribute nobody", async () => {
      m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
      // The shelter belongs to EVENT_B: a lookup that filters on the shift's event finds nothing.
      m.shelter.mockImplementation(({ where }: { where: Where }) =>
        Promise.resolve(query(where).params.includes(EVENT_A) ? undefined : { id: "shelter" }),
      );
      m.where.mockImplementation((where: unknown) => Promise.resolve(occupantRows(where)));
      await expect(
        runShiftAdminWorkflow("org", "actor", { action: "assign_shelter", shiftId: "shift", shelterId: "shelter" }),
      ).rejects.toMatchObject({ code: "not_found" });
      expect(m.values).not.toHaveBeenCalled();
    });
    it("counts only the shift's event occupants of an in-scope shelter", async () => {
      m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: EVENT_A });
      m.where
        .mockImplementationOnce((where: unknown) => Promise.resolve(occupantRows(where)))
        .mockResolvedValueOnce([
          { userId: "member", status: "confirmed", attendanceResponse: null, arrivalDate: null, departureDate: null },
        ])
        .mockResolvedValue([]);
      await expect(
        runShiftAdminWorkflow("org", "actor", { action: "assign_shelter", shiftId: "shift", shelterId: "shelter" }),
      ).resolves.toEqual({ assignedCount: 1, skippedCount: 0 });
      const lookup = query(m.shelter.mock.calls[0][0].where);
      expect(lookup.params).toEqual(["shelter", "org", EVENT_A]);
    });
    it("scopes an annual shift to the year's untagged shelter and assignments", async () => {
      m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28", year: 2030, eventId: null });
      m.where.mockImplementation((where: unknown) => {
        const { sql } = query(where);
        return Promise.resolve(sql.includes('"shelter_assignments"') ? occupantRows(where) : []);
      });
      await expect(
        runShiftAdminWorkflow("org", "actor", {
          action: "assign_shelter",
          shiftId: "shift",
          shelterId: "shelter",
          forceAssign: true,
        }),
      ).resolves.toEqual({ assignedCount: 1, skippedCount: 0 });
      expect(m.values).toHaveBeenCalledWith([expect.objectContaining({ userId: "annual" })]);
      const lookup = query(m.shelter.mock.calls[0][0].where);
      expect(lookup.params).toEqual(["shelter", "org", 2030]);
      expect(lookup.sql).toContain('"shelters"."event_id" is null');
    });
    it("notifies an untagged shift whose year differs from its date's year", async () => {
      // A post-season work weekend: the 2030 calendar owns a shift dated in 2031.
      m.shift.mockResolvedValue({ id: "shift", shiftDate: "2031-01-10", year: 2030, eventId: null });
      m.where.mockImplementation((where: unknown) => {
        const { sql, params } = query(where);
        const notify = sql.includes('"shift_signups"."status"') && params.includes(2030);
        return Promise.resolve(notify ? [{ ...assignment, shiftDate: "2031-01-10" }] : []);
      });
      await expect(
        runShiftAdminWorkflow("org", "actor", {
          action: "assign_member",
          shiftId: "shift",
          memberId: "member",
          forceAssign: true,
        }),
      ).resolves.toEqual({ assignedCount: 1, skippedCount: 0 });
      expect(m.email).toHaveBeenCalledWith(
        [expect.objectContaining({ to: "m@example.com" })],
        expect.anything(),
        "org",
      );
    });
    it("checks an untagged shift's travel against its own year's camp-year row", async () => {
      m.shift.mockResolvedValue({ id: "shift", shiftDate: "2031-01-10", year: 2030, eventId: null });
      m.where.mockImplementation((where: unknown) => {
        const { sql, params } = query(where);
        const travel = sql.includes('"member_camp_years"') && params.includes(2030);
        return Promise.resolve(
          travel ? [{ userId: "member", arrivalDate: "2031-01-11", departureDate: "2031-01-12" }] : [],
        );
      });
      await expect(
        runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
      ).rejects.toMatchObject({ code: "validation" });
      expect(m.values).not.toHaveBeenCalled();
    });
  });
});
