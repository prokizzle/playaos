import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelectForUpdate,
  mockSelectExisting,
  mockInsertReturning,
  mockInsertValues,
  mockShiftsFindMany,
  mockShiftsFindFirst,
  mockSelect,
  mockShiftWhere,
  mockTopInsertReturning,
  mockTopInsertValues,
  mockUpdateReturning,
  mockUpdateSet,
  mockDeleteReturning,
} = vi.hoisted(() => {
  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi.fn(() => ({
    returning: () => mockInsertReturning(),
  }));
  const mockTopInsertReturning = vi.fn();
  const mockTopInsertValues = vi.fn(() => ({
    returning: () => mockTopInsertReturning(),
  }));
  const mockUpdateReturning = vi.fn();
  const mockUpdateSet = vi.fn(() => ({
    where: () => ({ returning: () => mockUpdateReturning() }),
  }));
  const mockDeleteReturning = vi.fn();
  return {
    mockSelectForUpdate: vi.fn(),
    mockSelectExisting: vi.fn(),
    mockInsertReturning,
    mockInsertValues,
    mockShiftsFindMany: vi.fn(),
    mockShiftsFindFirst: vi.fn(),
    mockSelect: vi.fn(),
    mockShiftWhere: vi.fn(),
    mockTopInsertReturning,
    mockTopInsertValues,
    mockUpdateReturning,
    mockUpdateSet,
    mockDeleteReturning,
  };
});

const queueMocks = vi.hoisted(() => ({
  lock: vi.fn(),
  promote: vi.fn(),
  signup: vi.fn(),
  deleteWhere: vi.fn(),
  active: vi.fn(),
}));
vi.mock("./shift-queue", async (importOriginal) => {
  const real = await importOriginal<typeof import("./shift-queue")>();
  return {
    lockShiftRows: queueMocks.lock,
    promoteShiftWaitlist: queueMocks.promote,
    countActiveShiftSignups: queueMocks.active,
    participatesInShiftEvent: real.participatesInShiftEvent,
    ShiftCapacityBelowSignupsError: real.ShiftCapacityBelowSignupsError,
    ShiftParticipationRequiredError: real.ShiftParticipationRequiredError,
    // The participation-then-shift lock is exercised against Postgres (shift-signup-locks.integration);
    // here it reads the shift row the assignment tests queue on mockSelectForUpdate.
    lockShiftForSignup: async (_tx: unknown, _orgId: string, _shiftId: string, profileIds: string[]) => {
      const [row] = (await mockSelectForUpdate()) as {
        id: string;
        maxSlots: number | null;
        eventId?: string;
        participation?: { status: string; attendance_response?: string | null };
      }[];
      if (!row) return undefined;
      const participations = new Map(
        row.participation
          ? [
              [
                profileIds[0],
                {
                  profile_id: profileIds[0],
                  attendance_response: null,
                  arrival_date: null,
                  departure_date: null,
                  ...row.participation,
                },
              ],
            ]
          : [],
      );
      return {
        shift: { id: row.id, max_slots: row.maxSlots, event_id: row.eventId ?? null },
        participations,
        eventTimeZone: null,
      };
    },
  };
});
vi.mock("../client", () => ({
  dbAdmin: {
    select: mockSelect,
    query: {
      shifts: {
        findMany: mockShiftsFindMany,
        findFirst: mockShiftsFindFirst,
      },
    },
    insert: () => ({ values: mockTopInsertValues }),
    update: () => ({ set: mockUpdateSet }),
    delete: () => ({ where: () => ({ returning: () => mockDeleteReturning() }) }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        query: { shifts: { findFirst: mockShiftsFindFirst }, shiftSignups: { findFirst: queueMocks.signup } },
        update: () => ({ set: mockUpdateSet }),
        delete: () => ({ where: queueMocks.deleteWhere }),
        // The shift row lock reads mockSelectForUpdate through the lock helper mock above.
        select: () => ({
          from: () => ({
            where: () => mockSelectExisting(),
          }),
        }),
        insert: () => ({ values: mockInsertValues }),
      };
      return fn(tx);
    },
  },
}));

import { ShiftCapacityBelowSignupsError, ShiftParticipationRequiredError } from "./shift-queue";
import {
  assignMemberToShift,
  createShift,
  deleteShift,
  getShiftById,
  listAdminShifts,
  listShifts,
  removeShiftSignupAsAdmin,
  setShiftPublished,
  updateShift,
} from "./shifts";

describe("listShifts", () => {
  beforeEach(() => {
    mockShiftsFindMany.mockReset();
    mockShiftsFindMany.mockResolvedValue([]);
  });

  it("applies date, year, type, and published filters", async () => {
    await listShifts("org-1", {
      fromDate: "2026-08-01",
      toDate: "2026-09-01",
      year: 2026,
      shiftTypeId: "type-1",
      publishedOnly: true,
    });
    expect(mockShiftsFindMany).toHaveBeenCalledOnce();
    expect(mockShiftsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.anything(),
        with: expect.objectContaining({
          shiftType: expect.anything(),
          shiftSignups: expect.objectContaining({
            columns: expect.objectContaining({ canceledAt: true, waitlistedAt: true }),
          }),
        }),
        orderBy: expect.anything(),
      }),
    );
  });

  it("filters by the explicit event and ignores the legacy year when both are provided", async () => {
    await listShifts("org-1", { eventId: "event-1", year: 2026 });

    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(query.sql).toContain('"shifts"."event_id" =');
    expect(query.sql).not.toContain('"shifts"."year"');
  });

  it("reads only untagged rows of the year on the annual path (eventId null)", async () => {
    await listShifts("org-1", { eventId: null, year: 2026 });

    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(query.params).toEqual(["org-1", 2026]);
    expect(query.sql).toContain('"shifts"."year" =');
    expect(query.sql).toContain('"shifts"."event_id" is null');
  });

  it("reads a year alone as that year's annual rows, never an event's rows carrying the year", async () => {
    await listShifts("org-1", { year: 2026 });

    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(query.params).toEqual(["org-1", 2026]);
    expect(query.sql).toContain('"shifts"."year" =');
    expect(query.sql).toContain('"shifts"."event_id" is null');
  });

  it("adds no scope condition when neither year nor eventId is given", async () => {
    await listShifts("org-1", {});

    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(query.params).toEqual(["org-1"]);
    expect(query.sql).not.toContain('"shifts"."event_id"');
    expect(query.sql).not.toContain('"shifts"."year"');
  });

  it("annualOnly limits a year read to the year-scoped rows and is ignored on the event path", async () => {
    await listShifts("org-1", { year: 2019, annualOnly: true });
    await listShifts("org-1", { eventId: "event-1", annualOnly: true });
    const annual = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(annual.sql).toContain('"shifts"."year" =');
    expect(annual.sql).toContain('"shifts"."event_id" is null');
    expect(annual.params).toEqual(["org-1", 2019]);
    const event = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[1][0].where);
    expect(event.sql).not.toContain("is null");
    expect(event.params).toEqual(["org-1", "event-1"]);
  });

  it("applies a caller's null-capacity policy and active-only count inside the paginated SQL filter", async () => {
    await listShifts("org-1", { openOnly: true, nullCapacityDefault: 6, limit: 3, offset: 20 });
    const call = mockShiftsFindMany.mock.calls[0][0];
    const query = new PgDialect().sqlToQuery(call.where);
    expect(query.params).toEqual(["org-1", 6, "org-1"]);
    expect(query.sql).toContain('COALESCE("shifts"."max_slots",');
    expect(query.sql).toContain('"shift_signups"."shift_id" = "shifts"."id"');
    expect(query.sql).toContain('"shift_signups"."org_id"');
    expect(query.sql).toContain('"shift_signups"."canceled_at" IS NULL');
    expect(query.sql).toContain('"shift_signups"."waitlisted_at" IS NULL');
    expect(call).toMatchObject({ limit: 3, offset: 20 });
    expect(mockShiftsFindMany).toHaveBeenCalledTimes(1);
  });
  it("retains legacy null-as-unlimited filtering without an explicit caller policy", async () => {
    await listShifts("org-1", { openOnly: true });
    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where);
    expect(query.sql).toContain('"shifts"."max_slots" IS NULL OR');
    expect(query.sql).not.toContain("COALESCE");
    expect(query.params).toEqual(["org-1", "org-1"]);
  });
  it("does not replace an explicitly supplied zero fallback or apply capacity filtering when disabled", async () => {
    await listShifts("org-1", { openOnly: true, nullCapacityDefault: 0 });
    expect(new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[0][0].where).params).toEqual(["org-1", 0, "org-1"]);
    await listShifts("org-1", { openOnly: false, nullCapacityDefault: 6 });
    const query = new PgDialect().sqlToQuery(mockShiftsFindMany.mock.calls[1][0].where);
    expect(query.params).toEqual(["org-1"]);
    expect(query.sql).not.toContain("COALESCE");
  });

  it("works with no filters", async () => {
    await listShifts("org-1");
    expect(mockShiftsFindMany).toHaveBeenCalledOnce();
    expect(mockShiftsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.anything(),
        orderBy: expect.anything(),
      }),
    );
  });
});

describe("listAdminShifts", () => {
  beforeEach(() => {
    mockSelect.mockReset();
    let selection = 0;
    const shiftsPage = [
      {
        id: "shift-1",
        orgId: "org-1",
        shiftDate: "2026-08-25",
        year: 2026,
        eventId: "event-1",
        shiftTypeId: "type-1",
        shiftTypeName: "Kitchen",
        shiftTypeDescription: null,
        shiftTypeDurationHours: "3.00",
      },
      {
        id: "shift-2",
        orgId: "org-1",
        shiftDate: "2026-08-26",
        year: 2026,
        eventId: "event-1",
        shiftTypeId: "type-2",
        shiftTypeName: "Build",
        shiftTypeDescription: null,
        shiftTypeDurationHours: "2.00",
      },
    ];
    const signupRows = [
      {
        id: "signup-1",
        userId: "member-1",
        status: "signed_up",
        role: "volunteer",
        forceAssigned: true,
        canceledAt: null,
        waitlistedAt: null,
        memberId: "member-1",
        memberName: "Ada",
        dietaryRestrictions: ["nuts"],
        shiftId: "shift-1",
      },
      {
        id: "signup-2",
        userId: "member-2",
        status: "signed_up",
        role: "lead",
        forceAssigned: false,
        canceledAt: "2026-08-01T00:00:00Z",
        waitlistedAt: null,
        memberId: null,
        memberName: null,
        dietaryRestrictions: null,
        shiftId: "shift-1",
      },
    ];
    mockSelect.mockImplementation(() => {
      const current = selection++;
      const builder = {
        from: vi.fn(() => builder),
        leftJoin: vi.fn(() => builder),
        where: vi.fn((condition) => {
          if (current === 0) mockShiftWhere(condition);
          return builder;
        }),
        orderBy: vi.fn(() => (current === 0 ? builder : Promise.resolve(signupRows))),
        limit: vi.fn(() => builder),
        offset: vi.fn(() => Promise.resolve(shiftsPage)),
      };
      return builder;
    });
  });

  it("pages shifts before fetching and grouping org-scoped signup profiles", async () => {
    const rows = await listAdminShifts("org-1", { year: 2026, limit: 2, offset: 4 });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.eventId)).toEqual(["event-1", "event-1"]);
    expect(rows[0]?.shiftSignups).toEqual([
      expect.objectContaining({
        id: "signup-1",
        forceAssigned: true,
        canceledAt: null,
        waitlistedAt: null,
        member: { id: "member-1", name: "Ada", dietaryRestrictions: ["nuts"] },
      }),
      expect.objectContaining({ id: "signup-2", member: null, canceledAt: "2026-08-01T00:00:00Z" }),
    ]);
    expect(rows[1]?.shiftSignups).toEqual([]);
    expect(mockSelect).toHaveBeenCalledTimes(2);
  });

  it("filters the admin planner by explicit event identity instead of year", async () => {
    mockShiftWhere.mockReset();
    await listAdminShifts("org-1", { eventId: "event-1", year: 2026 });

    expect(mockShiftWhere).toHaveBeenCalledOnce();
    const query = new PgDialect().sqlToQuery(mockShiftWhere.mock.calls[0][0]);
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(query.sql).toContain('"shifts"."event_id" =');
    expect(query.sql).not.toContain('"shifts"."year"');
  });

  it("limits the annual path to untagged rows of the year", async () => {
    mockShiftWhere.mockReset();
    await listAdminShifts("org-1", { eventId: null, year: 2026 });

    const query = new PgDialect().sqlToQuery(mockShiftWhere.mock.calls[0][0]);
    expect(query.params).toEqual(["org-1", 2026]);
    expect(query.sql).toContain('"shifts"."year" =');
    expect(query.sql).toContain('"shifts"."event_id" is null');
  });
});

describe("getShiftById", () => {
  beforeEach(() => {
    mockShiftsFindFirst.mockReset();
  });

  it("returns shift row", async () => {
    mockShiftsFindFirst.mockResolvedValue({ id: "s1", orgId: "org-1" });
    await expect(getShiftById("s1", "org-1")).resolves.toEqual({ id: "s1", orgId: "org-1" });
    expect(mockShiftsFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        with: expect.objectContaining({
          shiftSignups: expect.objectContaining({
            columns: expect.objectContaining({ canceledAt: true, waitlistedAt: true }),
          }),
        }),
      }),
    );
  });
});

describe("createShift", () => {
  beforeEach(() => {
    mockTopInsertReturning.mockReset();
    mockTopInsertValues.mockReset();
    mockShiftsFindFirst.mockReset();
    mockTopInsertValues.mockImplementation(() => ({ returning: () => mockTopInsertReturning() }));
  });

  it("inserts org-scoped values and returns the refreshed shift", async () => {
    mockTopInsertReturning.mockResolvedValue([{ id: "shift-new" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-new", orgId: "org-1" });

    const result = await createShift("org-1", {
      shiftTypeId: "type-1",
      shiftDate: "2026-08-25",
      year: 2026,
      maxSlots: 4,
      isPublished: true,
    });

    expect(mockTopInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        shiftTypeId: "type-1",
        shiftDate: "2026-08-25",
        year: 2026,
        maxSlots: 4,
        isPublished: true,
        eventId: null,
      }),
    );
    expect(result).toEqual({ id: "shift-new", orgId: "org-1" });
  });

  it("writes the event id when one is given", async () => {
    mockTopInsertReturning.mockResolvedValue([{ id: "shift-new" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-new", orgId: "org-1" });

    await createShift("org-1", { shiftTypeId: "t", shiftDate: "2027-08-30", year: 2027, eventId: "event-1" });

    expect(mockTopInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", year: 2027 }));
  });

  it("returns undefined when the insert yields no row", async () => {
    mockTopInsertReturning.mockResolvedValue([]);
    await expect(
      createShift("org-1", { shiftTypeId: "t", shiftDate: "2026-08-25", year: 2026 }),
    ).resolves.toBeUndefined();
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    queueMocks.lock.mockReset().mockResolvedValue([{ id: "shift-1" }]);
    queueMocks.promote.mockReset().mockResolvedValue([]);
    queueMocks.active.mockReset().mockResolvedValue(0);
    mockUpdateReturning.mockReset();
    mockUpdateSet.mockReset();
    mockShiftsFindFirst.mockReset();
    mockUpdateSet.mockImplementation(() => ({ where: () => ({ returning: () => mockUpdateReturning() }) }));
  });

  it("sets only the provided columns and returns the refreshed shift", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1", orgId: "org-1", maxSlots: 10 });

    const result = await updateShift("shift-1", "org-1", { maxSlots: 10 });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ maxSlots: 10, updatedAt: expect.any(String) }),
    );
    expect(result).toEqual({ id: "shift-1", orgId: "org-1", maxSlots: 10 });
    expect(queueMocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateSet.mock.invocationCallOrder[0]);
    expect(queueMocks.promote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1");
    expect(queueMocks.promote.mock.invocationCallOrder[0]).toBeLessThan(
      mockShiftsFindFirst.mock.invocationCallOrder[0],
    );
  });

  it("refuses a capacity below the seated signups, under the lock and before writing (playa-0i3qp.5)", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: 6 }]);
    queueMocks.active.mockResolvedValue(4);

    const error = await updateShift("shift-1", "org-1", { maxSlots: 3 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ShiftCapacityBelowSignupsError);
    expect(error).toMatchObject({ activeSignups: 4, requestedCapacity: 3 });
    expect(queueMocks.lock.mock.invocationCallOrder[0]).toBeLessThan(queueMocks.active.mock.invocationCallOrder[0]);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("allows a capacity equal to the seated signups and skips the count when capacity is unchanged", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: 6 }]);
    queueMocks.active.mockResolvedValue(3);
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1" });

    await expect(updateShift("shift-1", "org-1", { maxSlots: 3 })).resolves.toEqual({ id: "shift-1" });
    await updateShift("shift-1", "org-1", { notes: "bring water" });
    expect(queueMocks.active).toHaveBeenCalledTimes(1);
  });

  it("keeps an over-assigned shift editable when its capacity is resubmitted unchanged or raised", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: 3 }]);
    queueMocks.active.mockResolvedValue(5);
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1" });

    await expect(updateShift("shift-1", "org-1", { maxSlots: 3, notes: "x" })).resolves.toEqual({ id: "shift-1" });
    await expect(updateShift("shift-1", "org-1", { maxSlots: 4 })).resolves.toEqual({ id: "shift-1" });
    expect(queueMocks.active).not.toHaveBeenCalled();
  });

  it("checks a move from the null default (6) to a smaller number like any other decrease", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: null }]);
    queueMocks.active.mockResolvedValue(5);

    await expect(updateShift("shift-1", "org-1", { maxSlots: 4 })).rejects.toBeInstanceOf(
      ShiftCapacityBelowSignupsError,
    );
  });

  it("treats a move from null to a number above the default as an increase", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: null }]);
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1" });

    await expect(updateShift("shift-1", "org-1", { maxSlots: 8 })).resolves.toEqual({ id: "shift-1" });
    expect(queueMocks.active).not.toHaveBeenCalled();
  });

  it("checks an explicit null capacity against the seated signups at its default of 6", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: null, max_slots: 10 }]);
    queueMocks.active.mockResolvedValue(8);

    const error = await updateShift("shift-1", "org-1", { maxSlots: null }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ShiftCapacityBelowSignupsError);
    expect(error).toMatchObject({ activeSignups: 8, requestedCapacity: 6 });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("updates when the locked row belongs to the expected event", async () => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: "event-1" }]);
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1", orgId: "org-1", eventId: "event-1" });

    const result = await updateShift("shift-1", "org-1", { maxSlots: 3 }, undefined, { expectedEventId: "event-1" });

    expect(result).toEqual({ id: "shift-1", orgId: "org-1", eventId: "event-1" });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.not.objectContaining({ eventId: expect.anything() }));
  });

  it.each([
    ["another event", "event-2"],
    ["no event", null],
  ])("returns undefined without writing when the locked row has %s", async (_label, lockedEventId) => {
    queueMocks.lock.mockResolvedValue([{ id: "shift-1", event_id: lockedEventId }]);

    await expect(
      updateShift("shift-1", "org-1", { maxSlots: 3 }, undefined, { expectedEventId: "event-1" }),
    ).resolves.toBeUndefined();
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(queueMocks.promote).not.toHaveBeenCalled();
  });

  it("returns undefined when no row matches (wrong org)", async () => {
    queueMocks.lock.mockResolvedValue([]);
    mockUpdateReturning.mockResolvedValue([]);
    await expect(updateShift("shift-1", "other-org", { maxSlots: 10 })).resolves.toBeUndefined();
  });
});

describe("removeShiftSignupAsAdmin", () => {
  beforeEach(() => {
    queueMocks.signup.mockReset().mockResolvedValue({ id: "signup", shiftId: "shift-1" });
    queueMocks.lock.mockReset().mockResolvedValue([{ id: "shift-1" }]);
    queueMocks.promote.mockReset().mockResolvedValue(["queued"]);
    queueMocks.deleteWhere.mockReset().mockReturnValue({ returning: mockDeleteReturning });
    mockDeleteReturning.mockReset().mockResolvedValue([{ id: "signup" }]);
  });
  it("locks the owned parent before deleting a guarded child and backfilling the queue", async () => {
    expect(await removeShiftSignupAsAdmin("signup", "org-1")).toBe(true);
    expect(queueMocks.lock).toHaveBeenCalledWith(expect.anything(), "org-1", ["shift-1"]);
    expect(queueMocks.lock.mock.invocationCallOrder[0]).toBeLessThan(
      queueMocks.deleteWhere.mock.invocationCallOrder[0],
    );
    const query = new PgDialect().sqlToQuery(queueMocks.deleteWhere.mock.calls[0][0]);
    expect(query.params).toEqual(["signup", "org-1", "shift-1"]);
    expect(queueMocks.promote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1");
    expect(mockDeleteReturning.mock.invocationCallOrder[0]).toBeLessThan(
      queueMocks.promote.mock.invocationCallOrder[0],
    );
  });
  it("returns false for a missing/foreign signup before locking or deleting", async () => {
    queueMocks.signup.mockResolvedValue(undefined);
    expect(await removeShiftSignupAsAdmin("foreign", "org-1")).toBe(false);
    expect(queueMocks.lock).not.toHaveBeenCalled();
    expect(queueMocks.deleteWhere).not.toHaveBeenCalled();
  });
  it("does not promote after the signup vanished during the parent-lock wait", async () => {
    mockDeleteReturning.mockResolvedValue([]);
    expect(await removeShiftSignupAsAdmin("signup", "org-1")).toBe(false);
    expect(queueMocks.promote).not.toHaveBeenCalled();
  });
  it("does not delete when the scoped parent disappeared", async () => {
    queueMocks.lock.mockResolvedValue([]);
    expect(await removeShiftSignupAsAdmin("signup", "org-1")).toBe(false);
    expect(queueMocks.deleteWhere).not.toHaveBeenCalled();
  });
});

describe("setShiftPublished", () => {
  beforeEach(() => {
    mockUpdateReturning.mockReset();
    mockUpdateSet.mockReset();
    mockShiftsFindFirst.mockReset();
    mockUpdateSet.mockImplementation(() => ({ where: () => ({ returning: () => mockUpdateReturning() }) }));
  });

  it("toggles isPublished and returns the refreshed shift", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1", orgId: "org-1", isPublished: true });

    const result = await setShiftPublished("shift-1", "org-1", true);

    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ isPublished: true }));
    expect(result).toEqual({ id: "shift-1", orgId: "org-1", isPublished: true });
  });

  it("returns undefined when the shift isn't in the org", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    await expect(setShiftPublished("shift-1", "other-org", false)).resolves.toBeUndefined();
  });
});

describe("deleteShift", () => {
  beforeEach(() => {
    mockDeleteReturning.mockReset();
  });

  it("returns true when a row is deleted", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: "shift-1" }]);
    await expect(deleteShift("shift-1", "org-1")).resolves.toBe(true);
  });

  it("returns false when no row matches the org", async () => {
    mockDeleteReturning.mockResolvedValue([]);
    await expect(deleteShift("shift-1", "other-org")).resolves.toBe(false);
  });
});

describe("assignMemberToShift", () => {
  const baseInput = { orgId: "org-1", shiftId: "shift-1", userId: "user-new" };

  beforeEach(() => {
    mockSelectForUpdate.mockReset();
    mockSelectExisting.mockReset();
    mockInsertReturning.mockReset();
    mockInsertValues.mockReset();
    mockInsertReturning.mockResolvedValue([{ id: "signup-new" }]);
    mockInsertValues.mockImplementation(() => ({ returning: () => mockInsertReturning() }));
  });

  it("throws when the shift doesn't exist in this org", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("Shift not found");
  });

  it("throws when the member is already on the shift", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "existing", userId: "user-new" }]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("already signed up");
  });

  it("throws when the shift is full", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 1 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "s1", userId: "u1" }]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("Shift is full");
  });

  it("refuses a non-participant on an event-tagged shift before inserting (playa-0i3qp.5)", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([
      { id: "shift-1", maxSlots: 6, eventId: "event-1", participation: { status: "pending" } },
    ]);
    await expect(assignMemberToShift(baseInput)).rejects.toBeInstanceOf(ShiftParticipationRequiredError);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("assigns a confirmed participant to an event-tagged shift", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([
      { id: "shift-1", maxSlots: 6, eventId: "event-1", participation: { status: "confirmed" } },
    ]);
    mockSelectExisting.mockResolvedValueOnce([]);
    await expect(assignMemberToShift(baseInput)).resolves.toEqual({ id: "signup-new" });
  });

  it("inserts a force_assigned signup when there's capacity", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([]);

    const result = await assignMemberToShift({ ...baseInput, assignedByUserId: "admin-1", role: "lead" });

    expect(result).toEqual({ id: "signup-new" });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "user-new",
        signedUpByUserId: "admin-1",
        role: "lead",
        status: "confirmed",
        forceAssigned: true,
        orgId: "org-1",
      }),
    );
  });
});
