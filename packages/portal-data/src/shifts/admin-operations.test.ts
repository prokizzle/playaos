import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  type: vi.fn(),
  shift: vi.fn(),
  signup: vi.fn(),
  values: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  set: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
  execute: vi.fn(),
  lock: vi.fn(),
  updateShift: vi.fn(),
  removeSignup: vi.fn(),
}));
vi.mock("@playa-os/db", () => ({
  lockShiftRows: mocks.lock,
  updateShift: mocks.updateShift,
  removeShiftSignupAsAdmin: mocks.removeSignup,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        query: {
          shiftTypes: { findFirst: mocks.type },
          shifts: { findFirst: mocks.shift },
          shiftSignups: { findFirst: mocks.signup },
        },
        insert: mocks.insert,
        delete: mocks.remove,
        update: () => ({ set: mocks.set }),
        select: mocks.select,
        execute: mocks.execute,
      }),
  },
}));
const { runShiftAdminOperation } = await import("./admin-operations");
const { shifts, shiftSignups } = await import("@playa-os/db/schema");
beforeEach(() => {
  vi.resetAllMocks();
  mocks.lock.mockImplementation(async (_tx, _org, ids: string[]) =>
    ids.map((id) => ({ id, shift_date: "2030-08-25" })),
  );
  mocks.updateShift.mockResolvedValue({ id: "shift" });
  mocks.removeSignup.mockResolvedValue(true);
  mocks.type.mockResolvedValue({ id: "type" });
  mocks.shift.mockResolvedValue({ id: "shift", startTime: "09:00", endTime: "11:00" });
  mocks.insert.mockReturnValue({ values: mocks.values });
  mocks.values.mockReturnValue({ returning: mocks.returning });
  mocks.returning.mockResolvedValue([{ id: "new" }]);
  mocks.remove.mockReturnValue({ where: mocks.where });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.select.mockReturnValue({ from: () => ({ where: mocks.where }) });
  mocks.where.mockResolvedValue([]);
});
it("rejects missing or foreign tenant shift types before writing", async () => {
  mocks.type.mockResolvedValue(undefined);
  await expect(
    runShiftAdminOperation("org", {
      action: "create_shift",
      shiftTypeId: "foreign",
      shiftDate: "2030-08-25",
      startTime: "09:00",
      endTime: "11:00",
      maxSlots: 2,
    }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(mocks.insert).not.toHaveBeenCalled();
});
it("derives each bulk row year from its date", async () => {
  await runShiftAdminOperation("org", {
    action: "bulk_create",
    shiftTypeId: "type",
    dates: ["2030-12-31", "2031-01-01"],
    startTime: "09:00",
    endTime: "11:00",
    maxSlots: 2,
  });
  expect(mocks.values).toHaveBeenCalledWith([
    expect.objectContaining({ orgId: "org", year: 2030 }),
    expect.objectContaining({ orgId: "org", year: 2031 }),
  ]);
});
it("validates a partial time update against stored time", async () => {
  await expect(
    runShiftAdminOperation("org", { action: "update_shift", id: "shift", startTime: "12:00" }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(mocks.set).not.toHaveBeenCalled();
});
it("refuses deletion of a type still in use", async () => {
  mocks.where.mockResolvedValue([{ count: 2 }]);
  await expect(runShiftAdminOperation("org", { action: "delete_type", id: "type" })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(mocks.remove).not.toHaveBeenCalled();
});
it("deletes scoped signups before their shifts in one transaction", async () => {
  mocks.where.mockResolvedValueOnce([{ id: "shift" }]);
  await expect(runShiftAdminOperation("org", { action: "clear_day", date: "2030-08-25" })).resolves.toEqual({
    deletedCount: 1,
  });
  expect(mocks.remove.mock.calls.map((args) => args[0])).toEqual([shiftSignups, shifts]);
});
it("copies structure across years without copying publication or assignments", async () => {
  mocks.where
    .mockResolvedValueOnce([
      { shiftTypeId: "type", startTime: "09:00", endTime: "11:00", maxSlots: 2, notes: "x", isPublished: true },
    ])
    .mockResolvedValueOnce([]);
  await expect(
    runShiftAdminOperation("org", { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" }),
  ).resolves.toEqual({ copiedCount: 1, skippedCount: 0 });
  expect(mocks.values).toHaveBeenCalledWith([
    {
      orgId: "org",
      shiftTypeId: "type",
      shiftDate: "2031-08-25",
      year: 2031,
      startTime: "09:00",
      endTime: "11:00",
      maxSlots: 2,
      notes: "x",
      isPublished: false,
    },
  ]);
});
const sourceDay = [
  { shiftTypeId: "type", startTime: "09:00", endTime: "11:00", maxSlots: 2, notes: null },
  { shiftTypeId: "type", startTime: "13:00", endTime: "15:00", maxSlots: 3, notes: null },
];
it("serializes copies into the same target day with an org-scoped advisory lock", async () => {
  mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
  await runShiftAdminOperation("org", { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" });
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  const query = mocks.execute.mock.calls[0]?.[0] as { queryChunks: unknown[] };
  expect(JSON.stringify(query.queryChunks)).toContain("pg_advisory_xact_lock(hashtext(");
  expect(query.queryChunks).toContain("org:shifts-copy:2031-08-25");
  expect(mocks.execute.mock.invocationCallOrder[0]).toBeLessThan(mocks.where.mock.invocationCallOrder[0] ?? 0);
});
it("copies nothing when the target day already has every source shift", async () => {
  mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce(sourceDay);
  await expect(
    runShiftAdminOperation("org", { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" }),
  ).resolves.toEqual({ copiedCount: 0, skippedCount: 2 });
  expect(mocks.insert).not.toHaveBeenCalled();
});
it("copies only the source shifts missing from the target day", async () => {
  mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([sourceDay[0]]);
  await expect(
    runShiftAdminOperation("org", { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" }),
  ).resolves.toEqual({ copiedCount: 1, skippedCount: 1 });
  expect(mocks.values).toHaveBeenCalledWith([expect.objectContaining({ startTime: "13:00", endTime: "15:00" })]);
});
it("rejects editing missing or foreign signups", async () => {
  mocks.signup.mockResolvedValue(undefined);
  await expect(
    runShiftAdminOperation("org", { action: "signup_role", id: "foreign", role: "volunteer" }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(mocks.set).not.toHaveBeenCalled();
});

it("can preserve immediate publication for the portal's day-copy workflow", async () => {
  mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
  await runShiftAdminOperation("org", {
    action: "copy_day",
    sourceDate: "2030-08-25",
    targetDate: "2031-08-25",
    publish: true,
  });
  expect(mocks.values).toHaveBeenCalledWith([
    expect.objectContaining({ isPublished: true }),
    expect.objectContaining({ isPublished: true }),
  ]);
});

it.each([
  { existing: [], copiedCount: 2, skippedCount: 2 },
  { existing: [sourceDay[0]], copiedCount: 1, skippedCount: 3 },
])("skips duplicate source slots with target $existing", async ({ existing, copiedCount, skippedCount }) => {
  mocks.where.mockResolvedValueOnce([...sourceDay, ...sourceDay]).mockResolvedValueOnce(existing);
  await expect(
    runShiftAdminOperation("org", {
      action: "copy_day",
      sourceDate: "2030-08-25",
      targetDate: "2031-08-25",
      publish: true,
    }),
  ).resolves.toEqual({ copiedCount, skippedCount });
  const inserted = mocks.values.mock.calls[0]?.[0] as Array<{ startTime: string; isPublished: boolean }>;
  expect(inserted).toHaveLength(copiedCount);
  expect(new Set(inserted.map((row) => row.startTime)).size).toBe(copiedCount);
  expect(inserted.every((row) => row.isPublished)).toBe(true);
});

it("locks the current parent before validating and delegating an admin capacity update", async () => {
  await expect(runShiftAdminOperation("org", { action: "update_shift", id: "shift", maxSlots: 6 })).resolves.toEqual({
    id: "shift",
  });
  expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", ["shift"]);
  expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.shift.mock.invocationCallOrder[0]);
  expect(mocks.updateShift).toHaveBeenCalledWith("shift", "org", { maxSlots: 6 }, expect.anything());
});
it("deletes only actual day parents locked before any child deletion", async () => {
  mocks.where.mockResolvedValueOnce([{ id: "shift-b" }, { id: "shift-a" }, { id: "gone" }]);
  mocks.lock.mockResolvedValue([
    { id: "shift-a", shift_date: "2030-08-25" },
    { id: "shift-b", shift_date: "2030-08-26" },
  ]);
  expect(await runShiftAdminOperation("org", { action: "clear_day", date: "2030-08-25" })).toEqual({ deletedCount: 1 });
  expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", ["shift-b", "shift-a", "gone"]);
  expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
  const children = new PgDialect().sqlToQuery(mocks.where.mock.calls[1][0]);
  expect(children.params).toEqual(["org", "shift-a"]);
});
it("delegates admin signup removal to the parent-lock and queue reconciliation helper", async () => {
  expect(await runShiftAdminOperation("org", { action: "remove_signup", id: "signup" })).toEqual({ id: "signup" });
  expect(mocks.removeSignup).toHaveBeenCalledWith("signup", "org", expect.anything());
  expect(mocks.remove).not.toHaveBeenCalled();
});
it("reports a concurrently vanished admin removal as not found", async () => {
  mocks.removeSignup.mockResolvedValue(false);
  await expect(runShiftAdminOperation("org", { action: "remove_signup", id: "gone" })).rejects.toMatchObject({
    code: "not_found",
  });
});
it("locks a role-only update's parent and guards the child against movement or concurrent deletion", async () => {
  mocks.signup.mockResolvedValue({ id: "signup", shiftId: "parent" });
  mocks.where.mockReturnValue({ returning: mocks.returning });
  expect(await runShiftAdminOperation("org", { action: "signup_role", id: "signup", role: "lead" })).toEqual({
    id: "signup",
  });
  expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org", ["parent"]);
  expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.set.mock.invocationCallOrder[0]);
  expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual(["signup", "org", "parent"]);
});
