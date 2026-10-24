import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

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
  activeYear: vi.fn(),
  cancel: vi.fn(),
  promote: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await import("../../../db/src/queries/shift-policy")),
  lockShiftRows: (await import("../../../db/src/queries/shift-queue")).lockShiftRows,
  promoteShiftWaitlist: m.promote,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: m.profile }, memberCampYears: { findFirst: m.travel } },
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
        },
        execute: m.execute,
        select: () => ({ from: () => ({ where: m.where }) }),
        insert: () => ({ values: m.values }),
        delete: m.remove,
      }),
  },
}));
vi.mock("./signup", () => ({ cancelShiftSignup: m.cancel }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.activeYear }));
const { getMobileShifts, runMemberShiftAction } = await import("./member-mobile");
beforeEach(() => {
  vi.resetAllMocks();
  m.promote.mockResolvedValue([]);
  m.profile.mockResolvedValue({ id: "self", status: "active" });
  m.cancel.mockResolvedValue({ ok: true, value: { canceled: true, promotedSignupId: "promoted" } });
  m.travel.mockResolvedValue({ arrivalDate: "2030-08-25", departureDate: "2030-08-30" });
  m.execute.mockResolvedValue([
    { id: "shift", shift_date: "2030-08-28", max_slots: 2, is_published: true, year: 2030 },
  ]);
  m.activeYear.mockResolvedValue({ year: 2030 });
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

it("pins the dashboard year and excludes canceled/waitlisted signup rows", async () => {
  m.rows.mockResolvedValue([{ id: "shift", date: "2030-08-28", maxSlots: 2, type: { id: "build" } }]);
  m.where.mockResolvedValue([{ id: "signup", shiftId: "shift", userId: "self", status: "signed_up" }]);
  const result = await getMobileShifts("org", "self", "my-shifts", "2030-08-20", 2030);
  expect(result.shifts[0]).toMatchObject({ signupId: "signup", currentSignups: 1 });
  const dialect = new PgDialect();
  const shiftCondition = dialect.sqlToQuery(m.readWhere.mock.calls[0][0]);
  expect(shiftCondition.params).toEqual(["org", true, "2030-08-20", 2030]);
  expect(shiftCondition.sql).toContain('"shifts"."year"');
  const signupCondition = dialect.sqlToQuery(m.where.mock.calls[0][0]);
  expect(signupCondition.sql).toContain('"canceled_at" is null');
  expect(signupCondition.sql).toContain('"waitlisted_at" is null');
});

it("returns no cross-year schedule when the camp has no active year", async () => {
  m.activeYear.mockResolvedValue(undefined);
  expect(await getMobileShifts("org", "self", "available", "2030-08-20")).toEqual({
    shifts: [],
    profile: { arrivalDate: null, departureDate: null, status: "active" },
  });
  expect(m.rows).not.toHaveBeenCalled();
  expect(m.travel).not.toHaveBeenCalled();
});
it("still rejects an unknown profile when no active year exists", async () => {
  m.activeYear.mockResolvedValue(undefined);
  m.profile.mockResolvedValue(undefined);
  await expect(getMobileShifts("org", "other", "available", "2030-08-20")).rejects.toMatchObject({ code: "not_found" });
});
it.each(["available", "my-shifts"] as const)(
  "restricts %s reads to published shifts in the active camp year",
  async (type) => {
    m.rows.mockResolvedValue([]);
    await getMobileShifts("org", "self", type, "2030-08-20");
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
