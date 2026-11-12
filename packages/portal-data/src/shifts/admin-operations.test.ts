import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  yearOnly: vi.fn(),
  window: vi.fn(),
  /** Whether the mocked dbAdmin.transaction callback is running. */
  tx: { open: false },
}));
vi.mock("./event-window", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-window")>()),
  loadEventShiftWindow: mocks.window,
}));
vi.mock("@playa-os/db", () => ({
  lockShiftRows: mocks.lock,
  updateShift: mocks.updateShift,
  removeShiftSignupAsAdmin: mocks.removeSignup,
  ShiftCapacityBelowSignupsError: class ShiftCapacityBelowSignupsError extends Error {},
  resolveYearOnlyEvent: mocks.yearOnly,
  getEventById: vi.fn(),
  eventMatchesYear: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (fn: (tx: unknown) => unknown) => {
      mocks.tx.open = true;
      try {
        return await fn({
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
        });
      } finally {
        mocks.tx.open = false;
      }
    },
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
  mocks.yearOnly.mockResolvedValue({ status: "missing" });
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

describe("event scope (ADR-132)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const createShift = {
    action: "create_shift" as const,
    shiftTypeId: "type",
    shiftDate: "2030-08-25",
    startTime: "09:00",
    endTime: "11:00",
    maxSlots: 2,
  };
  const params = (call: number) => new PgDialect().sqlToQuery(mocks.where.mock.calls[call][0]);

  it("tags a created shift with the scoped event", async () => {
    await runShiftAdminOperation("org", createShift, { year: 2030, eventId: EVENT_A });
    expect(mocks.values).toHaveBeenCalledWith([expect.objectContaining({ year: 2030, eventId: EVENT_A })]);
  });
  it("leaves an annual-path shift untagged", async () => {
    await runShiftAdminOperation(
      "org",
      { ...createShift, action: "bulk_create", dates: ["2030-08-25"] },
      { year: 2030 },
    );
    expect(mocks.values).toHaveBeenCalledWith([expect.objectContaining({ year: 2030, eventId: null })]);
  });
  it.each([{ year: 2030, eventId: EVENT_A }, { year: 2030 }])(
    "rejects a date outside the scope year before writing (%j)",
    async (scope) => {
      await expect(
        runShiftAdminOperation("org", { ...createShift, shiftDate: "2031-01-02" }, scope),
      ).rejects.toMatchObject({ code: "validation" });
      expect(mocks.insert).not.toHaveBeenCalled();
    },
  );
  it("rejects a scoped bulk create whose dates leave the scope year", async () => {
    const bulk = { ...createShift, action: "bulk_create" as const, dates: ["2030-12-31", "2031-01-01"] };
    await expect(runShiftAdminOperation("org", bulk, { year: 2030 })).rejects.toMatchObject({ code: "validation" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("clears only the scoped event's shifts, re-checked after the lock", async () => {
    mocks.where.mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    mocks.lock.mockResolvedValue([
      { id: "a", event_id: EVENT_A, year: 2030, shift_date: "2030-08-25" },
      { id: "b", event_id: EVENT_B, year: 2030, shift_date: "2030-08-25" },
    ]);
    expect(
      await runShiftAdminOperation(
        "org",
        { action: "clear_day", date: "2030-08-25" },
        { year: 2030, eventId: EVENT_A },
      ),
    ).toEqual({ deletedCount: 1 });
    expect(params(0).params).toEqual(["org", "2030-08-25", EVENT_A]);
    expect(params(1).params).toEqual(["org", "a"]);
  });
  it.each([
    ["an event's", { year: 2030, eventId: EVENT_A }],
    ["the annual", { year: 2030 }],
  ])("rejects a clear_day outside %s scope year before reading or deleting", async (_label, scope) => {
    await expect(
      runShiftAdminOperation("org", { action: "clear_day", date: "2031-01-02" }, scope),
    ).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("2031-01-02") });
    expect(mocks.where).not.toHaveBeenCalled();
    expect(mocks.lock).not.toHaveBeenCalled();
  });
  it("clears only untagged shifts of the year on the annual path", async () => {
    mocks.where.mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    mocks.lock.mockResolvedValue([
      { id: "a", event_id: null, year: 2030, shift_date: "2030-08-25" },
      { id: "b", event_id: EVENT_B, year: 2030, shift_date: "2030-08-25" },
    ]);
    expect(await runShiftAdminOperation("org", { action: "clear_day", date: "2030-08-25" }, { year: 2030 })).toEqual({
      deletedCount: 1,
    });
    const read = params(0);
    expect(read.params).toEqual(["org", "2030-08-25", 2030]);
    expect(read.sql).toContain('"event_id" is null');
    expect(params(1).params).toEqual(["org", "a"]);
  });
  it("keeps the legacy org-wide day clear when no scope is given", async () => {
    mocks.where.mockResolvedValueOnce([{ id: "a" }]);
    mocks.lock.mockResolvedValue([{ id: "a", event_id: EVENT_B, year: 2030, shift_date: "2030-08-25" }]);
    expect(await runShiftAdminOperation("org", { action: "clear_day", date: "2030-08-25" })).toEqual({
      deletedCount: 1,
    });
    expect(params(0).params).toEqual(["org", "2030-08-25"]);
  });
  it("copies within one event: both day reads and the insert carry the event", async () => {
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await runShiftAdminOperation(
      "org",
      { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2030-08-26" },
      { year: 2030, eventId: EVENT_A },
    );
    expect(params(0).params).toEqual(["org", "2030-08-25", EVENT_A]);
    expect(params(1).params).toEqual(["org", "2030-08-26", EVENT_A]);
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ eventId: EVENT_A, year: 2030 }),
      expect.objectContaining({ eventId: EVENT_A, year: 2030 }),
    ]);
  });
  it("annual copy reads the source date's own year's untagged shifts", async () => {
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await runShiftAdminOperation(
      "org",
      { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" },
      { year: 2031 },
    );
    expect(params(0).params).toEqual(["org", "2030-08-25", 2030]);
    expect(params(1).params).toEqual(["org", "2031-08-25", 2031]);
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ eventId: null, year: 2031 }),
      expect.objectContaining({ eventId: null, year: 2031 }),
    ]);
  });
  it("same-year copy reads the target scope without resolving the source year", async () => {
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await runShiftAdminOperation(
      "org",
      { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2030-08-26" },
      { year: 2030 },
    );
    expect(mocks.yearOnly).not.toHaveBeenCalled();
    expect(params(0).params).toEqual(["org", "2030-08-25", 2030]);
  });
  it("copies last year's event layout into this year's event", async () => {
    mocks.yearOnly.mockResolvedValue({ status: "matched", event: { id: EVENT_B, slug: "burn-2029" } });
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await expect(
      runShiftAdminOperation(
        "org",
        { action: "copy_day", sourceDate: "2029-08-25", targetDate: "2030-08-25" },
        { year: 2030, eventId: EVENT_A },
      ),
    ).resolves.toEqual({ copiedCount: 2, skippedCount: 0 });
    expect(mocks.yearOnly).toHaveBeenCalledWith("org", 2029);
    expect(params(0).params).toEqual(["org", "2029-08-25", EVENT_B]);
    expect(params(1).params).toEqual(["org", "2030-08-25", EVENT_A]);
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ eventId: EVENT_A, year: 2030, shiftDate: "2030-08-25" }),
      expect.objectContaining({ eventId: EVENT_A, year: 2030, shiftDate: "2030-08-25" }),
    ]);
  });
  it("copies an annual year's layout into an event", async () => {
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await expect(
      runShiftAdminOperation(
        "org",
        { action: "copy_day", sourceDate: "2029-08-25", targetDate: "2030-08-25" },
        { year: 2030, eventId: EVENT_A },
      ),
    ).resolves.toEqual({ copiedCount: 2, skippedCount: 0 });
    const read = params(0);
    expect(read.params).toEqual(["org", "2029-08-25", 2029]);
    expect(read.sql).toContain('"event_id" is null');
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ eventId: EVENT_A, year: 2030 }),
      expect.objectContaining({ eventId: EVENT_A, year: 2030 }),
    ]);
  });
  it("resolves another year's source scope before opening the transaction (Copilot #2298)", async () => {
    let calledInsideTx: boolean | undefined;
    mocks.yearOnly.mockImplementation(async () => {
      calledInsideTx = mocks.tx.open;
      return { status: "matched", event: { id: EVENT_B, slug: "burn-2029" } };
    });
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await runShiftAdminOperation(
      "org",
      { action: "copy_day", sourceDate: "2029-08-25", targetDate: "2030-08-25" },
      { year: 2030, eventId: EVENT_A },
    );
    expect(mocks.yearOnly).toHaveBeenCalledTimes(1);
    expect(calledInsideTx).toBe(false);
  });
  it("refuses a source year with several events and writes nothing", async () => {
    mocks.yearOnly.mockResolvedValue({
      status: "ambiguous",
      candidates: [
        { id: EVENT_A, slug: "regional" },
        { id: EVENT_B, slug: "main" },
      ],
    });
    await expect(
      runShiftAdminOperation(
        "org",
        { action: "copy_day", sourceDate: "2029-08-25", targetDate: "2030-08-25" },
        { year: 2030, eventId: EVENT_A },
      ),
    ).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("regional, main") });
    expect(mocks.where).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("rejects a copy target outside the event year before reading", async () => {
    await expect(
      runShiftAdminOperation(
        "org",
        { action: "copy_day", sourceDate: "2030-08-25", targetDate: "2031-08-25" },
        { year: 2030, eventId: EVENT_A },
      ),
    ).rejects.toMatchObject({ code: "validation" });
    expect(mocks.where).not.toHaveBeenCalled();
  });
});

describe("an event mapped to one camp year that starts the next (playa-0i3qp.11.107)", () => {
  const EVENT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  /** Main dates plus phases of an event mapped to camp year 2026 that runs in 2027. */
  const WINDOW = { startDate: "2027-08-20", endDate: "2027-09-05" };
  const createShift = {
    action: "create_shift" as const,
    shiftTypeId: "type",
    shiftDate: "2027-08-25",
    startTime: "09:00",
    endTime: "11:00",
    maxSlots: 2,
  };
  // The eventId-only scope carries the mapped year; an explicit year=2027 with the eventId must behave the same.
  const scopes = [
    ["eventId alone (mapped year 2026)", { year: 2026, eventId: EVENT }],
    ["year=2027 with the eventId", { year: 2027, eventId: EVENT }],
  ] as const;

  beforeEach(() => {
    mocks.window.mockResolvedValue(WINDOW);
  });

  it.each(scopes)("creates a shift on a date in the event window: %s", async (_label, scope) => {
    await runShiftAdminOperation("org", createShift, scope);
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ shiftDate: "2027-08-25", year: 2027, eventId: EVENT }),
    ]);
  });

  it.each(scopes)("bulk-creates shifts across the event window: %s", async (_label, scope) => {
    await runShiftAdminOperation(
      "org",
      { ...createShift, action: "bulk_create", dates: ["2027-08-20", "2027-09-05"] },
      scope,
    );
    expect(mocks.values).toHaveBeenCalledWith([
      expect.objectContaining({ shiftDate: "2027-08-20", eventId: EVENT }),
      expect.objectContaining({ shiftDate: "2027-09-05", eventId: EVENT }),
    ]);
  });

  it.each(scopes)("clears a day in the event window: %s", async (_label, scope) => {
    mocks.where.mockResolvedValueOnce([{ id: "a" }]);
    mocks.lock.mockResolvedValue([{ id: "a", event_id: EVENT, year: 2027, shift_date: "2027-08-25" }]);
    expect(await runShiftAdminOperation("org", { action: "clear_day", date: "2027-08-25" }, scope)).toEqual({
      deletedCount: 1,
    });
  });

  it.each(scopes)("copies a day within the event window without resolving another year: %s", async (_label, scope) => {
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await expect(
      runShiftAdminOperation("org", { action: "copy_day", sourceDate: "2027-08-25", targetDate: "2027-08-26" }, scope),
    ).resolves.toEqual({ copiedCount: 2, skippedCount: 0 });
    expect(mocks.yearOnly).not.toHaveBeenCalled();
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual(["org", "2027-08-25", EVENT]);
  });

  /** The window after a concurrent draft-date edit: it no longer holds the source date 2027-08-25. */
  const MOVED = { startDate: "2027-08-26", endDate: "2027-09-05" };
  const copyAcrossEdit = { action: "copy_day" as const, sourceDate: "2027-08-25", targetDate: "2027-08-27" };

  it("re-resolves the source when the window moves between classification and copy (#2487 review)", async () => {
    // The pre-transaction classification sees WINDOW (source inside); the first transaction then
    // reads the edited window. The retry classifies against MOVED and reads 2027's own source scope.
    let outsideReads = 0;
    mocks.window.mockImplementation(async () => {
      if (mocks.tx.open) return MOVED;
      outsideReads += 1;
      return outsideReads === 1 ? WINDOW : MOVED;
    });
    mocks.yearOnly.mockResolvedValue({ status: "matched", event: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } });
    mocks.where.mockResolvedValueOnce(sourceDay).mockResolvedValueOnce([]);
    await expect(runShiftAdminOperation("org", copyAcrossEdit, { year: 2026, eventId: EVENT })).resolves.toEqual({
      copiedCount: 2,
      skippedCount: 0,
    });
    expect(outsideReads).toBe(2);
    expect(mocks.yearOnly).toHaveBeenCalledOnce();
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([
      "org",
      "2027-08-25",
      "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    ]);
  });

  it("refuses with a conflict when the window keeps moving, copying nothing", async () => {
    // Outside every transaction the source is inside; inside, it never is.
    mocks.window.mockImplementation(async () => (mocks.tx.open ? MOVED : WINDOW));
    await expect(runShiftAdminOperation("org", copyAcrossEdit, { year: 2026, eventId: EVENT })).rejects.toMatchObject({
      code: "conflict",
      message: "The event's dates changed during the copy. Try again.",
    });
    expect(mocks.where).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it.each(scopes)("rejects a date outside the event window with the window: %s", async (_label, scope) => {
    await expect(
      runShiftAdminOperation("org", { ...createShift, shiftDate: "2027-09-06" }, scope),
    ).rejects.toMatchObject({
      code: "validation",
      message: "Shift date 2027-09-06 is outside this event's dates (2027-08-20 to 2027-09-05)",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("keeps the year check for an undated event, which has no window", async () => {
    mocks.window.mockResolvedValue(null);
    await expect(
      runShiftAdminOperation("org", { ...createShift, shiftDate: "2027-08-25" }, { year: 2026, eventId: EVENT }),
    ).rejects.toMatchObject({
      code: "validation",
      message: "Shift date 2027-08-25 is outside this event's year (2026)",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
