import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockShiftFindFirst, mockSignupFindFirst, mockExecute, mockSelectWhere, mockInsert, mockInsertValues } =
  vi.hoisted(() => ({
    mockShiftFindFirst: vi.fn(),
    mockSignupFindFirst: vi.fn(),
    mockExecute: vi.fn(),
    mockSelectWhere: vi.fn(),
    mockInsert: vi.fn(),
    mockInsertValues: vi.fn(),
  }));

const signupMocks = vi.hoisted(() => ({ conflict: vi.fn(), returning: vi.fn(), promote: vi.fn() }));

const cancelMocks = vi.hoisted(() => ({
  deleteWhere: vi.fn(),
  deleted: vi.fn(),
  updateWhere: vi.fn(),
  updated: vi.fn(),
}));

vi.mock("@playa-os/db", async () => ({
  ...(await import("../../../db/src/queries/shift-policy")),
  lockShiftRows: (await import("../../../db/src/queries/shift-queue")).lockShiftRows,
  promoteShiftWaitlist: signupMocks.promote,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

function createDb() {
  function makeSelectChain() {
    let pending: Promise<unknown> = Promise.resolve([]);
    const chain: Record<string, unknown> = {};
    chain.from = vi.fn(() => chain);
    chain.where = (...args: unknown[]) => {
      pending = mockSelectWhere(...args);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for the Drizzle select chain
    chain.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      pending.then(resolve, reject);
    return chain;
  }

  return {
    query: {
      shifts: { findFirst: mockShiftFindFirst },
      shiftSignups: { findFirst: mockSignupFindFirst },
    },
    delete: () => ({ where: cancelMocks.deleteWhere }),
    update: () => ({ set: () => ({ where: cancelMocks.updateWhere }) }),
    transaction: async <T>(callback: (tx: unknown) => Promise<T>) =>
      callback({
        execute: mockExecute,
        query: { shiftSignups: { findFirst: mockSignupFindFirst } },
        delete: () => ({ where: cancelMocks.deleteWhere }),
        update: () => ({ set: () => ({ where: cancelMocks.updateWhere }) }),
        select: vi.fn(() => makeSelectChain()),
        insert: mockInsert,
      }),
  };
}

import { cancelShiftSignup, signUpForShift } from "./signup";

describe("signUpForShift", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T15:00:00Z"));
    mockShiftFindFirst.mockResolvedValue({
      id: "shift-1",
      isPublished: true,
      startTime: null,
      shiftDate: "2026-08-30",
      maxSlots: 5,
    });
    mockSignupFindFirst.mockResolvedValue(undefined);
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: true, shift_date: "2026-08-30", start_time: null }]);
    mockSelectWhere.mockResolvedValue([{ count: 0 }]);
    mockInsertValues.mockReturnValue({ onConflictDoUpdate: signupMocks.conflict });
    signupMocks.conflict.mockReturnValue({ returning: signupMocks.returning });
    signupMocks.returning.mockResolvedValue([{ id: "signup-1", waitlistedAt: null }]);
    mockInsert.mockReturnValue({ values: mockInsertValues });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves a locked shift-not-found result", async () => {
    mockExecute.mockResolvedValue([]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "shift_not_found", error: "Shift not found" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });

  it("preserves a locked unpublished result", async () => {
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: false, shift_date: "2026-08-30", start_time: null }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "not_published", error: "Shift is not published" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a shift that starts while waiting for the row lock", async () => {
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "08:00" },
    ]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_started", error: "Shift has already started" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("interprets locked start times in Los Angeles time", async () => {
    vi.setSystemTime(new Date("2026-07-01T14:59:00Z"));
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "08:00" },
    ]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
  });

  it("rejects a locked past-date shift without a start time", async () => {
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: true, shift_date: "2026-06-30", start_time: null }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_started", error: "Shift has already started" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("signs up when capacity is available", async () => {
    mockSignupFindFirst.mockResolvedValue(undefined);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signupId).toEqual(expect.any(String));
      expect(result.value.waitlisted).toBe(false);
    }
    expect(mockInsertValues).toHaveBeenCalled();
    expect(mockInsertValues.mock.calls[0]?.[0]).not.toHaveProperty("waitlistedAt");
  });

  it("waitlists a signup when capacity is reached", async () => {
    mockSelectWhere.mockResolvedValue([{ count: 5 }]);
    signupMocks.returning.mockResolvedValue([{ id: "signup-1", waitlistedAt: "2026-07-01T12:00:00.000Z" }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signupId).toEqual(expect.any(String));
      expect(result.value.waitlisted).toBe(true);
    }
    expect(mockInsertValues).toHaveBeenCalled();
    expect(mockInsertValues.mock.calls[0]?.[0]).toHaveProperty("waitlistedAt", expect.any(String));
  });

  it.each([false, true])(
    "queues a self-signup behind existing members despite free capacity (revived: %s)",
    async (revived) => {
      mockSelectWhere.mockResolvedValue([{ count: 1 }]);
      mockSignupFindFirst.mockResolvedValue({ id: "older-queued-member" });
      const returnedId = revived ? "retained-canceled-id" : "new-signup-id";
      signupMocks.returning.mockResolvedValue([{ id: returnedId, waitlistedAt: "2026-07-01T15:00:00.000Z" }]);
      const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });
      expect(result).toEqual({ ok: true, value: { signupId: returnedId, waitlisted: true } });
      expect(mockInsertValues.mock.calls[0][0].waitlistedAt).toBe("2026-07-01T15:00:00.000Z");
      expect(signupMocks.conflict.mock.calls[0][0].set.waitlistedAt).toBe(
        mockInsertValues.mock.calls[0][0].waitlistedAt,
      );
      const lookup = new PgDialect().sqlToQuery(mockSignupFindFirst.mock.calls[0][0].where);
      expect(lookup.params).toEqual(["org-1", "shift-1"]);
      expect(lookup.sql).toContain('"org_id"');
      expect(lookup.sql).toContain('"shift_id"');
      expect(lookup.sql).toContain('"canceled_at" is null');
      expect(lookup.sql).toContain('"waitlisted_at" is not null');
      expect(mockExecute.mock.invocationCallOrder[0]).toBeLessThan(mockSignupFindFirst.mock.invocationCallOrder[0]);
    },
  );
  it("does not reserve capacity for canceled, foreign-org or other-shift historical queues", async () => {
    const rows = [
      { id: "canceled", orgId: "org-1", shiftId: "shift-1", canceledAt: "2026-06-01", waitlistedAt: "2026-05-01" },
      { id: "foreign", orgId: "other-org", shiftId: "shift-1", canceledAt: null, waitlistedAt: "2026-05-01" },
      { id: "other-shift", orgId: "org-1", shiftId: "other-shift", canceledAt: null, waitlistedAt: "2026-05-01" },
    ];
    mockSignupFindFirst.mockImplementation(({ where }) => {
      const query = new PgDialect().sqlToQuery(where);
      expect(query.sql).toContain('"canceled_at" is null');
      expect(query.sql).toContain('"waitlisted_at" is not null');
      return Promise.resolve(
        rows.find(
          (row) =>
            row.orgId === query.params[0] &&
            row.shiftId === query.params[1] &&
            row.canceledAt === null &&
            row.waitlistedAt !== null,
        ),
      );
    });
    expect(await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" })).toEqual({
      ok: true,
      value: { signupId: "signup-1", waitlisted: false },
    });
    expect(mockInsertValues.mock.calls[0][0]).not.toHaveProperty("waitlistedAt");
    expect(signupMocks.conflict.mock.calls[0][0].set.waitlistedAt).toBeNull();
  });

  it("returns already signed up when the insert conflicts", async () => {
    signupMocks.returning.mockResolvedValue([]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_signed_up", error: "Already signed up for this shift" });
  });
  it.each([false, true])("revives only a canceled own signup using actual locked capacity (full: %s)", async (full) => {
    mockSelectWhere.mockResolvedValue([{ count: full ? 5 : 0 }]);
    signupMocks.returning.mockResolvedValue([
      { id: "retained-canceled-id", waitlistedAt: full ? "2026-07-01T15:00:00Z" : null },
    ]);
    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });
    expect(result).toEqual({ ok: true, value: { signupId: "retained-canceled-id", waitlisted: full } });
    const conflict = signupMocks.conflict.mock.calls[0][0];
    expect(conflict.set).toMatchObject({
      canceledAt: null,
      status: "signed_up",
      signedUpByUserId: "user-1",
      role: "volunteer",
      forceAssigned: false,
    });
    expect(conflict.set.waitlistedAt).toBe(full ? "2026-07-01T15:00:00.000Z" : null);
    const condition = new PgDialect().sqlToQuery(conflict.setWhere);
    expect(condition.params).toEqual(["org-1", "shift-1", "user-1"]);
    expect(condition.sql).toContain('"canceled_at" is not null');
    expect(condition.sql).not.toContain('"waitlisted_at"');
    expect(mockSignupFindFirst).toHaveBeenCalledTimes(1);
  });
  it("leaves uncanceled duplicates unchanged", async () => {
    signupMocks.returning.mockResolvedValue([]);
    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });
    expect(result).toMatchObject({ ok: false, code: "already_signed_up" });
    expect(new PgDialect().sqlToQuery(signupMocks.conflict.mock.calls[0][0].setWhere).sql).toContain(
      '"canceled_at" is not null',
    );
  });
  it("reconciles stranded queue members before counting capacity for the next admission", async () => {
    signupMocks.promote.mockImplementation(async () => {
      mockSelectWhere.mockResolvedValue([{ count: 5 }]);
      return ["older-queued"];
    });
    signupMocks.returning.mockResolvedValue([{ id: "new-signup", waitlistedAt: "2026-07-01T15:00:00Z" }]);
    expect(
      await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" }),
    ).toMatchObject({ ok: true, value: { waitlisted: true } });
    expect(signupMocks.promote.mock.invocationCallOrder[0]).toBeLessThan(mockSelectWhere.mock.invocationCallOrder[0]);
  });
});

describe("cancelShiftSignup", () => {
  const input = () => ({ db: createDb(), orgId: "org-1", signupId: "mine", userId: "user-1" });
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T14:59:00Z"));
    mockSignupFindFirst
      .mockResolvedValueOnce({ id: "mine", userId: "user-1", shiftId: "shift-1" })
      .mockResolvedValueOnce({ id: "mine", canceledAt: null, waitlistedAt: null });
    mockExecute.mockResolvedValue([{ id: "shift-1", shift_date: "2026-07-01", start_time: "08:00", max_slots: 2 }]);
    cancelMocks.deleteWhere.mockReturnValue({ returning: cancelMocks.deleted });
    cancelMocks.deleted.mockResolvedValue([{ id: "mine" }]);
    signupMocks.promote.mockResolvedValue(["queued", "second-queued"]);
  });
  afterEach(() => vi.useRealTimers());
  it("locks the parent, rereads ownership, deletes then delegates all queue advancement", async () => {
    expect(await cancelShiftSignup(input())).toEqual({
      ok: true,
      value: { canceled: true, promotedSignupId: "queued" },
    });
    const dialect = new PgDialect();
    const lock = dialect.sqlToQuery(mockExecute.mock.calls[0][0]);
    expect(lock.sql).toContain("for update");
    expect(lock.sql).toContain("order by");
    expect(lock.params).toEqual(["org-1", "shift-1"]);
    expect(dialect.sqlToQuery(mockSignupFindFirst.mock.calls[1][0].where).params).toEqual([
      "mine",
      "org-1",
      "shift-1",
      "user-1",
    ]);
    expect(dialect.sqlToQuery(cancelMocks.deleteWhere.mock.calls[0][0]).params).toEqual([
      "mine",
      "org-1",
      "user-1",
      "shift-1",
    ]);
    expect(signupMocks.promote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", {
      nullCapacity: undefined,
      timeZone: undefined,
    });
    expect(cancelMocks.deleted.mock.invocationCallOrder[0]).toBeLessThan(
      signupMocks.promote.mock.invocationCallOrder[0],
    );
  });
  it.each([
    { canceledAt: null, waitlistedAt: "queued" },
    { canceledAt: "canceled", waitlistedAt: null },
  ])("does not promote for nonoccupying cancellation %j", async (state) => {
    mockSignupFindFirst
      .mockReset()
      .mockResolvedValueOnce({ id: "mine", userId: "user-1", shiftId: "shift-1" })
      .mockResolvedValueOnce({ id: "mine", ...state });
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: true, value: { promotedSignupId: null } });
    expect(signupMocks.promote).not.toHaveBeenCalled();
  });
  it("uses the coordinator's no-capacity result without reporting false promotion", async () => {
    signupMocks.promote.mockResolvedValue([]);
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: true, value: { promotedSignupId: null } });
  });
  it("rejects a foreign signup before locking", async () => {
    mockSignupFindFirst.mockReset().mockResolvedValue({ userId: "other" });
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: false, code: "not_your_signup" });
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it("does not double-promote a row removed while awaiting the lock", async () => {
    mockSignupFindFirst
      .mockReset()
      .mockResolvedValueOnce({ id: "mine", userId: "user-1", shiftId: "shift-1" })
      .mockResolvedValueOnce(undefined);
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: false, code: "signup_not_found" });
    expect(signupMocks.promote).not.toHaveBeenCalled();
  });
  it("does not promote if deletion loses a race", async () => {
    cancelMocks.deleted.mockResolvedValue([]);
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: false, code: "signup_not_found" });
    expect(signupMocks.promote).not.toHaveBeenCalled();
  });
  it("permits cancellation just before Pacific start", async () => {
    expect((await cancelShiftSignup(input())).ok).toBe(true);
  });
  it("rejects cancellation at Pacific start", async () => {
    vi.setSystemTime(new Date("2026-07-01T15:00:00Z"));
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: false, code: "shift_already_started" });
    expect(cancelMocks.deleted).not.toHaveBeenCalled();
  });
  it.each([null, "08:00"])("default rejects past shifts, including null start (%s)", async (start_time) => {
    mockExecute.mockResolvedValue([{ shift_date: "2026-06-30", start_time, max_slots: 2 }]);
    expect(await cancelShiftSignup(input())).toMatchObject({ ok: false, code: "shift_already_started" });
    expect(cancelMocks.deleted).not.toHaveBeenCalled();
  });
  it.each([null, "08:00"])(
    "mobile allows past owned deletion without backfilling historical slots (%s)",
    async (start_time) => {
      mockExecute.mockResolvedValue([{ shift_date: "2026-06-30", start_time, max_slots: 2 }]);
      expect(await cancelShiftSignup({ ...input(), allowPastCancellation: true })).toMatchObject({
        ok: true,
        value: { promotedSignupId: null },
      });
      expect(signupMocks.promote).not.toHaveBeenCalled();
    },
  );
  it("forwards a mobile caller's null-capacity policy without changing the canonical default", async () => {
    await cancelShiftSignup({ ...input(), allowPastCancellation: true, nullCapacity: 2 });
    expect(signupMocks.promote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", { nullCapacity: 2 });
  });
  it("allows a legacy null-event signup when its locked parent shift belongs to the selected event", async () => {
    mockSignupFindFirst
      .mockReset()
      .mockResolvedValueOnce({ id: "mine", userId: "user-1", shiftId: "shift-1", eventId: null })
      .mockResolvedValueOnce({ id: "mine", canceledAt: null, waitlistedAt: null });
    mockExecute.mockResolvedValue([
      { id: "shift-1", event_id: "event-1", shift_date: "2026-07-01", start_time: "08:00", max_slots: 2 },
    ]);

    expect(await cancelShiftSignup({ ...input(), eventId: "event-1" })).toMatchObject({ ok: true });
    expect(cancelMocks.deleted).toHaveBeenCalled();
  });
  it("does not allow a legacy null-event signup when its parent shift belongs to another event", async () => {
    mockSignupFindFirst
      .mockReset()
      .mockResolvedValueOnce({ id: "mine", userId: "user-1", shiftId: "shift-1", eventId: null });
    mockExecute.mockResolvedValue([
      { id: "shift-1", event_id: "event-2", shift_date: "2026-07-01", start_time: "08:00", max_slots: 2 },
    ]);

    expect(await cancelShiftSignup({ ...input(), eventId: "event-1" })).toMatchObject({
      ok: false,
      code: "signup_not_found",
    });
    expect(cancelMocks.deleted).not.toHaveBeenCalled();
  });
});
