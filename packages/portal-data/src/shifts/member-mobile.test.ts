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
vi.mock("../queries/active-year", () => ({ getActiveYear: vi.fn() }));
const { getMobileShifts, runMemberShiftAction } = await import("./member-mobile");
beforeEach(() => {
  vi.resetAllMocks();
  m.profile.mockResolvedValue({ id: "self", status: "active" });
  m.travel.mockResolvedValue({ arrivalDate: "2030-08-25", departureDate: "2030-08-30" });
  m.execute.mockResolvedValue([{ id: "shift", shift_date: "2030-08-28", max_slots: 2 }]);
  m.where.mockResolvedValue([]);
  m.values.mockReturnValue({ onConflictDoNothing: () => ({ returning: m.returning }) });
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
  m.signup.mockResolvedValue(undefined);
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "other" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.remove).not.toHaveBeenCalled();
});
it("cancels owned signup without imposing a new past-shift gate", async () => {
  m.signup.mockResolvedValue({ id: "mine" });
  await expect(runMemberShiftAction("org", "self", { action: "cancel", signupId: "mine" })).resolves.toEqual({
    success: true,
  });
  expect(m.remove).toHaveBeenCalledOnce();
  expect(m.execute).not.toHaveBeenCalled();
});

it("pins the dashboard year and excludes canceled/waitlisted signup rows", async () => {
  m.rows.mockResolvedValue([{ id: "shift", date: "2030-08-28", maxSlots: 2, type: { id: "build" } }]);
  m.where.mockResolvedValue([{ id: "signup", shiftId: "shift", userId: "self", status: "signed_up" }]);
  const result = await getMobileShifts("org", "self", "my-shifts", "2030-08-20", 2030);
  expect(result.shifts[0]).toMatchObject({ signupId: "signup", currentSignups: 1 });
  const dialect = new PgDialect();
  const shiftCondition = dialect.sqlToQuery(m.readWhere.mock.calls[0][0]);
  expect(shiftCondition.params).toEqual(["org", "2030-08-20", 2030]);
  expect(shiftCondition.sql).toContain('"shifts"."year"');
  const signupCondition = dialect.sqlToQuery(m.where.mock.calls[0][0]);
  expect(signupCondition.sql).toContain('"canceled_at" is null');
  expect(signupCondition.sql).toContain('"waitlisted_at" is null');
});
