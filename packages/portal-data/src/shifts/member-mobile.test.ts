import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  profile: vi.fn(),
  rows: vi.fn(),
  readWhere: vi.fn(),
  travel: vi.fn(),
  signup: vi.fn(),
  execute: vi.fn(),
  where: vi.fn(),
  values: vi.fn(),
  returning: vi.fn(),
  remove: vi.fn(),
  conflict: vi.fn(),
  org: vi.fn(),
  cancel: vi.fn(),
  promote: vi.fn(),
  participation: vi.fn(),
  eventStatus: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await import("../../../db/src/queries/shift-policy")),
  lockShiftRows: (await import("../../../db/src/queries/shift-queue")).lockShiftRows,
  lockShiftForSignup: (await import("./signup-lock.test-utils")).fakeLockShiftForSignup,
  participatesInShiftEvent: (await import("../../../db/src/queries/shift-queue")).participatesInShiftEvent,
  promoteShiftWaitlist: m.promote,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: m.profile },
      memberCampYears: { findFirst: m.travel },
      eventParticipations: { findFirst: m.participation },
    },
    select: () => ({
      from: () => ({
        innerJoin: () => ({ where: m.readWhere }),
        where: m.where,
      }),
    }),
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        query: {
          profiles: { findFirst: m.profile },
          memberCampYears: { findFirst: m.travel },
          shiftSignups: { findFirst: m.signup },
          eventParticipations: { findFirst: m.participation },
          events: { findFirst: m.eventStatus },
          organizations: { findFirst: m.org },
        },
        execute: m.execute,
        select: () => ({ from: () => ({ where: m.where }) }),
        insert: () => ({ values: m.values }),
        delete: m.remove,
      }),
  },
}));
vi.mock("./signup", async (original) => ({
  isNotParticipantError: (await original<typeof import("./signup")>()).isNotParticipantError,
  cancelShiftSignup: m.cancel,
}));
const {
  getMobileShifts,
  runMemberShiftAction,
  ShiftEventReadOnlyError,
  ShiftNotParticipantError,
  ShiftSchedulingDisabledError,
} = await import("./member-mobile");
beforeEach(() => {
  vi.resetAllMocks();
  m.promote.mockResolvedValue([]);
  m.eventStatus.mockResolvedValue({ status: "published" });
  m.profile.mockResolvedValue({ id: "self", status: "active" });
  m.cancel.mockResolvedValue({ ok: true, value: { canceled: true, promotedSignupId: "promoted" } });
  m.travel.mockResolvedValue({ arrivalDate: "2030-08-25", departureDate: "2030-08-30" });
  m.execute.mockResolvedValue([
    { id: "shift", shift_date: "2030-08-28", max_slots: 2, is_published: true, year: 2030 },
  ]);
  // No preset and no explicit features: the legacy default turns every feature on.
  m.org.mockResolvedValue({ features: null, preset: null });
  m.where.mockResolvedValue([]);
  m.values.mockReturnValue({ onConflictDoUpdate: m.conflict });
  m.conflict.mockReturnValue({ returning: m.returning });
  m.returning.mockResolvedValue([{ id: "signup" }]);
  m.remove.mockReturnValue({ where: m.where });
  m.readWhere.mockReturnValue({ orderBy: m.rows });
});
it("rejects inactive members before locking or inserting", async () => {
  m.profile.mockResolvedValue({ status: "pending" });
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toThrow(
    "Only active",
  );
  expect(m.execute).not.toHaveBeenCalled();
});
it("rejects full shifts without a waitlist row", async () => {
  m.where.mockResolvedValue([{ userId: "one" }, { userId: "two" }]);
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
    message: "Shift is full",
  });
  expect(m.values).not.toHaveBeenCalled();
});
it("checks travel against the shift date", async () => {
  m.travel.mockResolvedValue({ arrivalDate: "2030-08-29", departureDate: "2030-08-30" });
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toThrow(
    "outside your attendance",
  );
  expect(m.values).not.toHaveBeenCalled();
});
it("uses the authenticated profile as both member and actor", async () => {
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).resolves.toEqual({
    success: true,
  });
  expect(m.values).toHaveBeenCalledWith({
    orgId: "org",
    shiftId: "shift",
    userId: "self",
    signedUpByUserId: "self",
    status: "signed_up",
  });
});
it("reports uniqueness conflicts", async () => {
  m.returning.mockResolvedValue([]);
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
  });
});
it("refuses cancel for absent or foreign signup", async () => {
  m.cancel.mockResolvedValue({ ok: false, code: "signup_not_found", error: "Signup not found" });
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "other" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.remove).not.toHaveBeenCalled();
});
it("cancels owned signup without imposing a new past-shift gate", async () => {
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "mine" })).resolves.toEqual({
    success: true,
  });
  expect(m.cancel).toHaveBeenCalledWith(
    expect.objectContaining({
      orgId: "org",
      userId: "self",
      signupId: "mine",
      allowPastCancellation: true,
      nullCapacity: 2,
    }),
  );
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.execute).not.toHaveBeenCalled();
});

it("reads the annual scope's untagged shifts and excludes canceled/waitlisted signup rows", async () => {
  m.rows.mockResolvedValue([{ id: "shift", date: "2030-08-28", maxSlots: 2, type: { id: "build" } }]);
  m.where.mockResolvedValue([{ id: "signup", shiftId: "shift", userId: "self", status: "signed_up" }]);
  const result = await getMobileShifts("org", "self", "my-shifts", "2030-08-20", { year: 2030 });
  expect(result.shifts[0]).toMatchObject({ signupId: "signup", currentSignups: 1 });
  const dialect = new PgDialect();
  const shiftCondition = dialect.sqlToQuery(m.readWhere.mock.calls[0][0]);
  expect(shiftCondition.params).toEqual(["org", true, "2030-08-20", 2030]);
  expect(shiftCondition.sql).toContain('"shifts"."year"');
  expect(shiftCondition.sql).toContain('"shifts"."event_id" is null');
  const signupCondition = dialect.sqlToQuery(m.where.mock.calls[0][0]);
  expect(signupCondition.sql).toContain('"canceled_at" is null');
  expect(signupCondition.sql).toContain('"waitlisted_at" is null');
});

it("rejects an unknown profile", async () => {
  m.profile.mockResolvedValue(undefined);
  await expect(getMobileShifts("org", "other", "available", "2030-08-20", { year: 2030 })).rejects.toMatchObject({
    code: "not_found",
  });
});
it.each(["available", "my-shifts"] as const)(
  "restricts %s reads to published shifts in the given camp year",
  async (type) => {
    m.rows.mockResolvedValue([]);
    await getMobileShifts("org", "self", type, "2030-08-20", { year: 2030 });
    const query = new PgDialect().sqlToQuery(m.readWhere.mock.calls[0][0]);
    expect(query.sql).toContain('"is_published" =');
    expect(query.params).toEqual(["org", true, "2030-08-20", 2030]);
  },
);
it("rejects an unpublished shift even if its id is known", async () => {
  m.execute.mockResolvedValue([
    { id: "hidden", shift_date: "2030-08-28", max_slots: 2, is_published: false, year: 2030 },
  ]);
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "hidden" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.values).not.toHaveBeenCalled();
  const lock = new PgDialect().sqlToQuery(m.execute.mock.calls[0][0]);
  expect(lock.sql).toContain('"shifts"."is_published"');
  expect(lock.sql).toContain("for update");
});
it("uses the shift's actual camp year for travel even when its calendar date differs", async () => {
  m.execute.mockResolvedValue([
    { id: "shift", shift_date: "2030-08-28", max_slots: 2, is_published: true, year: 2029 },
  ]);
  await runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" });
  const travel = new PgDialect().sqlToQuery(m.travel.mock.calls[0][0].where);
  expect(travel.params).toEqual(["org", "self", 2029]);
});
it("counts only occupying signups for capacity and duplicate checks", async () => {
  await runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" });
  const condition = new PgDialect().sqlToQuery(m.where.mock.calls[0][0]);
  expect(condition.sql).toContain('"canceled_at" is null');
  expect(condition.sql).toContain('"waitlisted_at" is null');
  expect(m.values).toHaveBeenCalledOnce();
});
it("revives a canceled owned row without overwriting active or queued signups", async () => {
  await runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" });
  const conflict = m.conflict.mock.calls[0][0];
  expect(conflict.set).toEqual({
    canceledAt: null,
    waitlistedAt: null,
    status: "signed_up",
    signedUpByUserId: "self",
    forceAssigned: false,
  });
  const condition = new PgDialect().sqlToQuery(conflict.setWhere);
  expect(condition.sql).toContain('"canceled_at" is not null');
  expect(condition.sql).not.toContain('"waitlisted_at" is not null');
  expect(condition.params).toEqual(["org", "shift", "self"]);
});
it("rejects an active duplicate without inserting or reviving it", async () => {
  m.where.mockResolvedValue([{ userId: "self" }]);
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
    message: "Already signed up for this shift",
  });
  expect(m.values).not.toHaveBeenCalled();
});

it("does not let a queued member skip the waitlist through mobile signup even when a slot is free", async () => {
  m.signup.mockResolvedValue({ id: "queued", userId: "self", canceledAt: null, waitlistedAt: "2030-08-01T00:00:00Z" });
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
    message: "Already signed up for this shift",
  });
  expect(m.values).not.toHaveBeenCalled();
  const condition = new PgDialect().sqlToQuery(m.signup.mock.calls[0][0].where);
  expect(condition.params).toEqual(["org", "shift"]);
  expect(condition.sql).toContain('"canceled_at" is null');
  expect(condition.sql).toContain('"waitlisted_at" is not null');
});

it("does not let a new mobile signup bypass another member's queue after a slot opens", async () => {
  m.signup.mockImplementation(({ where }) => {
    const condition = new PgDialect().sqlToQuery(where);
    return condition.params.includes("self") ? undefined : { userId: "waiting-member" };
  });
  m.where.mockResolvedValue([]);
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
    message: "This shift has a waitlist",
  });
  expect(m.values).not.toHaveBeenCalled();
  const query = m.signup.mock.calls[0][0];
  expect(query.columns).toEqual({ userId: true });
  const condition = new PgDialect().sqlToQuery(query.where);
  expect(condition.params).toEqual(["org", "shift"]);
  expect(condition.sql).not.toContain('"user_id"');
  expect(condition.sql).toContain('"canceled_at" is null');
  expect(condition.sql).toContain('"waitlisted_at" is not null');
});

it("maps a foreign canonical cancellation to the mobile not-found contract", async () => {
  m.cancel.mockResolvedValue({ ok: false, code: "not_your_signup", error: "Cannot cancel another member's signup" });
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "foreign" })).rejects.toMatchObject({
    code: "not_found",
    message: "Signup not found",
  });
});
it("surfaces canonical cancellation failures instead of reporting false success", async () => {
  m.cancel.mockResolvedValue({ ok: false, code: "internal", error: "Failed to cancel shift signup" });
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "mine" })).rejects.toThrow(
    "Failed to cancel shift signup",
  );
});

it("reconciles older queued members before deciding whether a direct mobile admission fits", async () => {
  m.promote.mockImplementation(async () => {
    m.where.mockResolvedValue([{ userId: "older-one" }, { userId: "older-two" }]);
    return ["older-one", "older-two"];
  });
  await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toMatchObject({
    code: "conflict",
    message: "Shift is full",
  });
  expect(m.promote).toHaveBeenCalledWith(expect.anything(), "org", "shift", { nullCapacity: 2 });
  expect(m.values).not.toHaveBeenCalled();
});

describe("event scope (ADR-132)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const shiftWhere = (call = 0) => new PgDialect().sqlToQuery(m.readWhere.mock.calls[call][0]);
  beforeEach(() => {
    m.rows.mockResolvedValue([{ id: "shift", date: "2030-08-28", maxSlots: 2, type: { id: "build" } }]);
    m.participation.mockResolvedValue({
      arrivalDate: "2030-08-27",
      departureDate: "2030-08-29",
      status: "confirmed",
      attendanceResponse: "attending",
    });
  });

  it("reads only the event's shifts and participation travel dates on the event path", async () => {
    const result = await getMobileShifts("org", "self", "available", "2030-08-20", { year: 2030, eventId: EVENT_A });
    const query = shiftWhere();
    expect(query.sql).toContain('"shifts"."event_id" = $');
    expect(query.sql).not.toContain('"shifts"."year"');
    expect(query.params).toEqual(["org", true, "2030-08-20", EVENT_A]);
    expect(m.travel).not.toHaveBeenCalled();
    expect(new PgDialect().sqlToQuery(m.participation.mock.calls[0][0].where).params).toEqual(["org", EVENT_A, "self"]);
    expect(result.profile).toMatchObject({ arrivalDate: "2030-08-27", departureDate: "2030-08-29" });
    expect(result.shifts[0]).toMatchObject({ isEligible: true });
  });

  it("keeps two same-year events apart", async () => {
    await getMobileShifts("org", "self", "available", "2030-08-20", { year: 2030, eventId: EVENT_A });
    await getMobileShifts("org", "self", "available", "2030-08-20", { year: 2030, eventId: EVENT_B });
    expect(shiftWhere(0).params).toContain(EVENT_A);
    expect(shiftWhere(0).params).not.toContain(EVENT_B);
    expect(shiftWhere(1).params).toContain(EVENT_B);
    expect(shiftWhere(1).params).not.toContain(EVENT_A);
  });

  it("reads only the year's untagged shifts on the annual path", async () => {
    await getMobileShifts("org", "self", "available", "2030-08-20", { year: 2030 });
    const query = shiftWhere();
    expect(query.sql).toContain('"shifts"."event_id" is null');
    expect(query.params).toEqual(["org", true, "2030-08-20", 2030]);
    expect(m.participation).not.toHaveBeenCalled();
  });

  it.each([
    ["has no participation row", undefined],
    ["is not confirmed", { status: "pending", attendanceResponse: null }],
    ["declined attendance", { status: "confirmed", attendanceResponse: "not_attending" }],
  ])("marks event shifts ineligible when the member %s", async (_label, participation) => {
    m.participation.mockResolvedValue(participation);
    const result = await getMobileShifts("org", "self", "available", "2030-08-20", { year: 2030, eventId: EVENT_A });
    expect(result.shifts[0]).toMatchObject({ isEligible: false });
  });
});

describe("event-tagged mobile signup (ADR-132)", () => {
  const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const signup = () => runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" });
  beforeEach(() => {
    m.execute.mockResolvedValue([
      { id: "shift", event_id: EVENT, shift_date: "2030-08-28", max_slots: 2, is_published: true, year: 2030 },
    ]);
    m.participation.mockResolvedValue({
      arrivalDate: "2030-08-27",
      departureDate: "2030-08-29",
      status: "confirmed",
      attendanceResponse: "attending",
    });
  });

  it.each([
    ["has no participation row", undefined],
    ["is not confirmed", { status: "pending", attendanceResponse: null }],
    ["declined attendance", { status: "confirmed", attendanceResponse: "not_attending" }],
  ])("refuses the signup when the member %s, matching GET isEligible", async (_label, participation) => {
    m.participation.mockResolvedValue(participation);
    await expect(signup()).rejects.toBeInstanceOf(ShiftNotParticipantError);
    expect(m.values).not.toHaveBeenCalled();
    // An event shift never falls back to the annual mirror (member_camp_years), even with no row.
    expect(m.travel).not.toHaveBeenCalled();
  });

  it("checks the shift date against the participation's travel dates, not the camp year", async () => {
    m.travel.mockResolvedValue({ arrivalDate: "2030-08-01", departureDate: "2030-09-30" });
    m.participation.mockResolvedValue({
      arrivalDate: "2030-08-29",
      departureDate: "2030-08-30",
      status: "confirmed",
      attendanceResponse: "attending",
    });
    await expect(signup()).rejects.toThrow("outside your attendance");
    expect(m.travel).not.toHaveBeenCalled();
    expect(m.values).not.toHaveBeenCalled();
  });

  it("admits a confirmed participant inside their dates, scoped to org, event and member", async () => {
    m.travel.mockResolvedValue({ arrivalDate: "2030-09-01", departureDate: "2030-09-02" });
    await expect(signup()).resolves.toEqual({ success: true });
    expect(m.participation).toHaveBeenCalledWith({ orgId: "org", eventId: EVENT, profileId: "self" });
    expect(m.travel).not.toHaveBeenCalled();
  });

  it("answers a draft event's shift as not found before checking participation (ADR-128)", async () => {
    m.eventStatus.mockResolvedValue({ status: "draft" });
    // Locked first (playa-0i3qp.5), but visibility is decided before the status is used.
    m.participation.mockResolvedValue(undefined);
    await expect(signup()).rejects.toThrow("Shift not found");
    expect(m.values).not.toHaveBeenCalled();
  });

  it("refuses a signup on an archived event as read-only (ADR-128)", async () => {
    m.eventStatus.mockResolvedValue({ status: "archived" });
    await expect(signup()).rejects.toBeInstanceOf(ShiftEventReadOnlyError);
    expect(m.values).not.toHaveBeenCalled();
  });

  it("maps a read-only cancel to ShiftEventReadOnlyError", async () => {
    m.cancel.mockResolvedValue({ ok: false, code: "event_read_only", error: "read-only" });
    await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "s" })).rejects.toBeInstanceOf(
      ShiftEventReadOnlyError,
    );
  });

  it("refuses the signup when the event's shift scheduling is off (playa-0i3qp.11.70)", async () => {
    m.eventStatus.mockResolvedValue({
      status: "published",
      preset: null,
      featureOverrides: { ShiftScheduling: false },
    });
    await expect(signup()).rejects.toBeInstanceOf(ShiftSchedulingDisabledError);
    expect(m.values).not.toHaveBeenCalled();
  });

  it("refuses the signup when the event needs travel dates and the participation has none", async () => {
    // ShelterManagement is on by the legacy default, so the event asks for both dates.
    m.participation.mockResolvedValue({
      arrivalDate: null,
      departureDate: "2030-08-29",
      status: "confirmed",
      attendanceResponse: "attending",
    });
    await expect(signup()).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("arrival") });
    expect(m.values).not.toHaveBeenCalled();
  });

  it("admits a participation without dates when the event does not manage shelter", async () => {
    m.eventStatus.mockResolvedValue({
      status: "published",
      preset: null,
      featureOverrides: { ShelterManagement: false },
    });
    m.participation.mockResolvedValue({
      arrivalDate: null,
      departureDate: null,
      status: "confirmed",
      attendanceResponse: "attending",
    });
    await expect(signup()).resolves.toEqual({ success: true });
  });

  it("refuses a shift that has already started", async () => {
    m.execute.mockResolvedValue([
      {
        id: "shift",
        event_id: EVENT,
        shift_date: "2020-08-28",
        start_time: "09:00",
        max_slots: 2,
        is_published: true,
        year: 2020,
      },
    ]);
    m.participation.mockResolvedValue({
      arrivalDate: "2020-08-27",
      departureDate: "2020-08-29",
      status: "confirmed",
      attendanceResponse: "attending",
    });
    await expect(signup()).rejects.toMatchObject({ code: "validation", message: "This shift has already started" });
    expect(m.values).not.toHaveBeenCalled();
  });

  it("keeps the camp-year travel check for an untagged shift", async () => {
    m.execute.mockResolvedValue([
      { id: "shift", event_id: null, shift_date: "2030-08-28", max_slots: 2, is_published: true, year: 2030 },
    ]);
    await expect(signup()).resolves.toEqual({ success: true });
    expect(m.participation).not.toHaveBeenCalled();
    expect(m.travel).toHaveBeenCalledTimes(1);
  });
});

describe("participation FK on signup", () => {
  const fkError = (constraint: string) =>
    Object.assign(new Error("insert or update violates foreign key constraint"), {
      code: "23503",
      constraint_name: constraint,
    });

  it("maps the participation FK violation to ShiftNotParticipantError", async () => {
    m.returning.mockRejectedValue(
      new Error("Failed query", { cause: fkError("shift_signups_participation_same_event_fkey") }),
    );
    await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toBeInstanceOf(
      ShiftNotParticipantError,
    );
  });

  it("rethrows any other foreign key violation unchanged", async () => {
    const other = fkError("shift_signups_shift_same_org_fkey");
    m.returning.mockRejectedValue(other);
    await expect(runMemberShiftAction("org", "self", { action: "signup", shiftId: "shift" })).rejects.toBe(other);
  });
});
