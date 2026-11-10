import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetActiveYear,
  mockSapAllocationsFindFirst,
  mockSapDayAllocationsFindMany,
  mockSapAssignmentsFindMany,
  mockProfilesFindFirst,
  mockSelectWhere,
  mockInsertValues,
  mockInsertResult,
  mockUpdateSet,
  mockUpdateResult,
  mockDeleteReturning,
  mockDeleteWhere,
  mockTransaction,
  mockTxSelectWhere,
  mockTxUpdateWhere,
  mockTxUpdateSet,
  mockTxUpdateReturning,
  mockTxInsertReturning,
  mockForUpdate,
  mockTxExecute,
  mockEventParticipationsFindFirst,
  mockAssertEventWritable,
  mockLockOrgKeyShare,
  mockLockShelterProfiles,
  mockTxWhere,
  mockTxDayFindFirst,
} = vi.hoisted(() => ({
  mockGetActiveYear: vi.fn(),
  mockSapAllocationsFindFirst: vi.fn(),
  mockSapDayAllocationsFindMany: vi.fn(),
  mockSapAssignmentsFindMany: vi.fn(),
  mockProfilesFindFirst: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockInsertValues: vi.fn(),
  mockInsertResult: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockUpdateResult: vi.fn(),
  mockDeleteReturning: vi.fn(),
  mockDeleteWhere: vi.fn(),
  mockTransaction: vi.fn(),
  mockTxSelectWhere: vi.fn(),
  mockTxUpdateWhere: vi.fn(),
  mockTxUpdateSet: vi.fn(),
  mockTxUpdateReturning: vi.fn(),
  mockTxInsertReturning: vi.fn(),
  mockForUpdate: vi.fn(),
  mockTxExecute: vi.fn(),
  mockEventParticipationsFindFirst: vi.fn(),
  mockAssertEventWritable: vi.fn(),
  mockLockOrgKeyShare: vi.fn(),
  mockLockShelterProfiles: vi.fn(),
  mockTxWhere: vi.fn(),
  mockTxDayFindFirst: vi.fn(),
}));

/**
 * Minimal Drizzle select-chain stub: resolves to `rows` when awaited, and also
 * supports `.for("update")` / `.limit()` (each returns a promise of `rows`).
 */
function selectChain(rows: unknown) {
  type Lockable = Promise<unknown> & { for: (mode: string) => Promise<unknown> };
  const lockable = (): Lockable => {
    const p = Promise.resolve(rows) as Lockable;
    p.for = (mode: string) => {
      mockForUpdate(mode);
      return Promise.resolve(rows);
    };
    return p;
  };
  const promise = lockable() as Lockable & {
    for: (mode: string) => Lockable & { limit: () => Promise<unknown> };
    limit: () => Lockable;
  };
  promise.for = (mode: string) => {
    mockForUpdate(mode);
    const locked = lockable() as Lockable & { limit: () => Promise<unknown> };
    locked.limit = () => Promise.resolve(rows);
    return locked;
  };
  promise.limit = () => lockable();
  return promise;
}

vi.mock("./active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mockAssertEventWritable }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mockLockOrgKeyShare }));
vi.mock("../shelters/profile-lock", () => ({ lockShelterProfiles: mockLockShelterProfiles }));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { __table: "profiles", id: "p.id", orgId: "p.org_id" },
  eventParticipations: {
    __table: "event_participations",
    orgId: "ep.org_id",
    eventId: "ep.event_id",
    profileId: "ep.profile_id",
  },
  sapAllocations: {
    __table: "sap_allocations",
    id: "sa.id",
    year: "sa.year",
    eventId: "sa.event_id",
    orgId: "sa.org_id",
  },
  sapAssignments: {
    __table: "sap_assignments",
    id: "sas.id",
    orgId: "sas.org_id",
    year: "sas.year",
    eventId: "sas.event_id",
    arrivalDate: "sas.arrival_date",
  },
  sapDayAllocations: {
    __table: "sap_day_allocations",
    id: "sda.id",
    orgId: "sda.org_id",
    year: "sda.year",
    eventId: "sda.event_id",
    accessDate: "sda.access_date",
  },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      sapAllocations: { findFirst: mockSapAllocationsFindFirst },
      sapDayAllocations: { findMany: mockSapDayAllocationsFindMany },
      sapAssignments: { findMany: mockSapAssignmentsFindMany },
      profiles: { findFirst: mockProfilesFindFirst },
      eventParticipations: { findFirst: mockEventParticipationsFindFirst },
    },
    select: () => ({ from: () => ({ where: () => mockSelectWhere() }) }),
    insert: (table: { __table?: string }) => ({
      values: (values: unknown) => {
        mockInsertValues(table.__table, values);
        // Real Promise, so plain `await` and `.returning()` both work off native
        // `.then` — no need for a custom thenable.
        const resultPromise: Promise<unknown> & { returning?: () => Promise<unknown> } = mockInsertResult();
        resultPromise.returning = () => resultPromise;
        return resultPromise;
      },
    }),
    update: (table: { __table?: string }) => ({
      set: (values: unknown) => {
        mockUpdateSet(table.__table, values);
        return {
          where: () => {
            const resultPromise: Promise<unknown> & { returning?: () => Promise<unknown> } = mockUpdateResult();
            resultPromise.returning = () => resultPromise;
            return resultPromise;
          },
        };
      },
    }),
    delete: () => ({
      where: (where: unknown) => {
        mockDeleteWhere(where);
        return { returning: () => mockDeleteReturning() };
      },
    }),
    transaction: (fn: (tx: unknown) => unknown) => {
      mockTransaction();
      const tx = {
        select: () => ({
          from: () => ({
            // Supports both the locking read used by upsertSapDayAllocation /
            // createSapAssignment (`.where().for("update").limit(1)`) and the
            // plain count (`.where()`).
            where: (where: unknown) => {
              mockTxWhere(where);
              return selectChain(mockTxSelectWhere());
            },
          }),
        }),
        execute: (...args: unknown[]) => mockTxExecute(...args),
        update: (table: { __table?: string }) => ({
          set: (values: unknown) => {
            mockTxUpdateSet(table.__table, values);
            return {
              where: () => {
                const resultPromise = Promise.resolve(mockTxUpdateWhere()) as Promise<unknown> & {
                  returning?: () => Promise<unknown>;
                };
                resultPromise.returning = () => mockTxUpdateReturning();
                return resultPromise;
              },
            };
          },
        }),
        insert: (table: { __table?: string }) => ({
          values: (values: unknown) => {
            mockInsertValues(table.__table, values);
            // Awaited directly (allocation upsert) or through `.returning()` (assignment, day).
            const resultPromise: Promise<unknown> & { returning?: () => Promise<unknown> } = mockInsertResult();
            resultPromise.returning = () => mockTxInsertReturning();
            return resultPromise;
          },
        }),
        delete: () => ({
          where: (where: unknown) => {
            mockDeleteWhere(where);
            const resultPromise: Promise<unknown> & { returning?: () => Promise<unknown> } = Promise.resolve(undefined);
            resultPromise.returning = () => mockDeleteReturning();
            return resultPromise;
          },
        }),
        query: { sapDayAllocations: { findFirst: mockTxDayFindFirst } },
      };
      return fn(tx);
    },
  },
}));

vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),

  isUniqueViolation: (e: unknown) => (e as { code?: string })?.code === "23505",
}));

vi.mock("@playa-os/portal-infra/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
  ValidationError: class ValidationError extends Error {},
}));

import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { PgDialect } from "drizzle-orm/pg-core";

import {
  createSapAssignment,
  deleteSapAssignment,
  deleteSapDayAllocation,
  getSapAllocation,
  insertSapDayAllocation,
  requireActiveSapYear,
  updateSapAllocation,
  updateSapAssignment,
  upsertSapDayAllocation,
} from "./sap";

beforeEach(() => {
  vi.clearAllMocks();
  mockTxSelectWhere.mockReset();
  mockTxInsertReturning.mockReset();
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockUpdateResult.mockResolvedValue(undefined);
  mockInsertResult.mockResolvedValue(undefined);
  mockSelectWhere.mockResolvedValue([{ assigned: 0 }]);
  mockTxSelectWhere.mockResolvedValue([{ assigned: 0 }]);
  mockAssertEventWritable.mockReset().mockResolvedValue(undefined);
  mockLockOrgKeyShare.mockReset().mockResolvedValue(undefined);
  mockLockShelterProfiles.mockReset().mockImplementation(async (_tx, _org, ids: string[]) => new Set(ids));
  mockDeleteReturning.mockReset().mockResolvedValue([{ id: "row-1" }]);
});

/** The call order of the first call of each mock, for lock-order assertions. */
const firstCall = (mock: { mock: { invocationCallOrder: number[] } }) => mock.mock.invocationCallOrder[0] ?? -1;

describe("requireActiveSapYear", () => {
  it("throws ConflictError when the org has no active camp year", async () => {
    mockGetActiveYear.mockResolvedValueOnce(null);
    await expect(requireActiveSapYear("org-1")).rejects.toThrow(ConflictError);
  });

  it("returns the active year", async () => {
    await expect(requireActiveSapYear("org-1")).resolves.toBe(2026);
  });
});

describe("getSapAllocation", () => {
  it("defaults totalAllocated/notes when no allocation row exists yet", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    mockSelectWhere.mockResolvedValueOnce([{ assigned: 3 }]);

    const result = await getSapAllocation("org-1");

    expect(result).toEqual({ year: 2026, eventId: null, totalAllocated: 0, notes: null, totalAssigned: 3 });
  });
});

describe("updateSapAllocation", () => {
  it("creates an independent legacy allocation when another org has one", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);

    await updateSapAllocation("org-1", { totalAllocated: 10 });

    expect(mockInsertValues).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ orgId: "org-1" }));
  });

  it("inserts when no row exists, and returns the summary without re-validating the active year", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    const result = await updateSapAllocation("org-1", { totalAllocated: 10, notes: "test" });

    expect(mockInsertValues).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ totalAllocated: 10 }));
    expect(result).toEqual({ year: 2026, eventId: null, totalAllocated: 10, notes: "test", totalAssigned: 2 });
    // requireActiveSapYear is only called once (up front) — a second call after the
    // write would re-open the race where a year change turns a successful write
    // into a misleading error.
    expect(mockGetActiveYear).toHaveBeenCalledTimes(1);
  });

  it("updates the existing row when it belongs to this org", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "alloc-1" }]);

    await updateSapAllocation("org-1", { totalAllocated: 5 });

    expect(mockTxUpdateSet).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ totalAllocated: 5 }));
  });

  it("translates a unique-violation race on insert into a ConflictError", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockInsertResult.mockRejectedValueOnce({ code: "23505" });

    await expect(updateSapAllocation("org-1", { totalAllocated: 5 })).rejects.toThrow(ConflictError);
  });

  it("takes the org KEY SHARE, then checks the event, then writes, in one transaction (ADR-132)", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);

    await updateSapAllocation("org-1", { totalAllocated: 5, year: 2027, eventId: "event-a" });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    expect(firstCall(mockLockOrgKeyShare)).toBeLessThan(firstCall(mockAssertEventWritable));
    expect(firstCall(mockAssertEventWritable)).toBeLessThan(firstCall(mockInsertValues));
  });

  it("refuses an archived event's allocation without writing", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(updateSapAllocation("org-1", { totalAllocated: 5, year: 2027, eventId: "event-a" })).rejects.toThrow(
      "read only",
    );
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("checks an annual allocation's null event, which passes", async () => {
    await updateSapAllocation("org-1", { totalAllocated: 5 });
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", null);
  });
});

describe("upsertSapDayAllocation", () => {
  it("takes the day advisory lock before counting assigned SAPs", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 0 }]);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-new" }]);

    await upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 });

    expect(mockTxExecute).toHaveBeenCalledTimes(1);
    expect(mockTxExecute.mock.invocationCallOrder[0]).toBeLessThan(mockTxSelectWhere.mock.invocationCallOrder[0]);
  });

  it("creates an independent day allocation when another org has the same date", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-2" }]);

    await expect(
      upsertSapDayAllocation("org-1", { accessDate: "2026-08-20", slotsAvailable: 5 }),
    ).resolves.toMatchObject({
      id: "day-2",
      accessDate: "2026-08-20",
    });
  });

  it("rejects reducing slots below the count already assigned for that day", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1" }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 4 }]);

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-20", slotsAvailable: 2 })).rejects.toThrow(
      ConflictError,
    );
  });

  it("creates a new day allocation when none exists yet", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-2" }]);

    const result = await upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 });

    expect(result).toEqual({
      id: "day-2",
      year: 2026,
      eventId: null,
      accessDate: "2026-08-21",
      slotsAvailable: 10,
      notes: null,
    });
  });

  it("refuses a new allocation below the count of assignments already on an uncapped date", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 4 }]);

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 2 })).rejects.toThrow(
      ConflictError,
    );
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("translates a unique-violation race on insert into a ConflictError", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockRejectedValueOnce({ code: "23505" });

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 })).rejects.toThrow(
      ConflictError,
    );
  });
});

describe("upsertSapDayAllocation event check (ADR-132)", () => {
  it("takes the org KEY SHARE and day key before the event SHARE, and the day row after it", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 0 }]);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-1" }]);

    await upsertSapDayAllocation("org-1", {
      accessDate: "2027-08-20",
      slotsAvailable: 4,
      year: 2027,
      eventId: "event-a",
    });

    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    const order = [
      firstCall(mockLockOrgKeyShare),
      firstCall(mockTxExecute),
      firstCall(mockAssertEventWritable),
      firstCall(mockForUpdate),
      firstCall(mockTxInsertReturning),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  it("refuses an archived event's day without writing", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(
      upsertSapDayAllocation("org-1", { accessDate: "2027-08-20", slotsAvailable: 4, year: 2027, eventId: "event-a" }),
    ).rejects.toThrow("read only");
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });
});

describe("insertSapDayAllocation", () => {
  it("refuses a date another add already created, after taking the day lock, and writes nothing", async () => {
    // The concurrent add committed first: under the lock this one sees its row.
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1" }]);

    await expect(insertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 })).rejects.toThrow(
      ConflictError,
    );

    expect(mockTxExecute).toHaveBeenCalledTimes(1);
    expect(mockTxExecute.mock.invocationCallOrder[0]).toBeLessThan(mockTxSelectWhere.mock.invocationCallOrder[0]);
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("inserts the day when none exists", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-new" }]);

    await expect(
      insertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 }),
    ).resolves.toMatchObject({ id: "day-new", accessDate: "2026-08-21", slotsAvailable: 10 });
  });
});

function assignmentRow(overrides?: Partial<Record<string, unknown>>) {
  return {
    id: "assign-1",
    userId: "user-1",
    year: 2026,
    sapNumber: null,
    vehicleDescription: null,
    licensePlate: null,
    arrivalDate: null,
    notes: null,
    ...overrides,
  };
}

describe("createSapAssignment", () => {
  it("throws NotFoundError when the member isn't in this org, before the event check", async () => {
    mockLockShelterProfiles.mockResolvedValueOnce(new Set());

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(NotFoundError);
    expect(mockAssertEventWritable).not.toHaveBeenCalled();
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("finds a member sent as an uppercase id, and locks and inserts the lowercase id Postgres returns", async () => {
    const member = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    // Postgres answers the lock with its own lowercase ids, whatever case the caller sent.
    mockLockShelterProfiles.mockImplementationOnce(
      async (_tx: unknown, _org: string, ids: string[]) => new Set(ids.map((id) => id.toLowerCase())),
    );
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow({ userId: member })]);

    const result = await createSapAssignment("org-1", { userId: member.toUpperCase() });

    expect(result.id).toBe("assign-1");
    expect(mockLockShelterProfiles).toHaveBeenCalledWith(expect.anything(), "org-1", [member]);
    expect(mockInsertValues).toHaveBeenCalledWith("sap_assignments", expect.objectContaining({ userId: member }));
  });

  it("translates a unique-violation (duplicate member/year or reused SAP number) into a ConflictError", async () => {
    mockTxInsertReturning.mockRejectedValueOnce({ code: "23505" });

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(ConflictError);
  });

  it("creates the assignment without touching the day row when there is no arrival date", async () => {
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow()]);

    const result = await createSapAssignment("org-1", { userId: "user-1" });

    expect(result.id).toBe("assign-1");
    // No arrival date → nothing to lock or capacity-check.
    expect(mockTxSelectWhere).not.toHaveBeenCalled();
    expect(mockForUpdate).not.toHaveBeenCalled();
  });

  it("locks the day row before inserting and creates when slots remain", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 3 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow({ arrivalDate: "2026-08-20" })]);

    const result = await createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" });

    expect(result.id).toBe("assign-1");
    // The row lock is taken before the insert — that ordering is the fix.
    expect(mockForUpdate).toHaveBeenCalledTimes(1);
    expect(mockForUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockTxInsertReturning.mock.invocationCallOrder[0]);
    expect(mockTxExecute).toHaveBeenCalledTimes(1);
    expect(mockTxExecute.mock.invocationCallOrder[0]).toBeLessThan(mockForUpdate.mock.invocationCallOrder[0]);
  });

  it("locks org, member profile, day key, event, then the day row, before the insert", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 3 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 0 }]);
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow({ arrivalDate: "2026-08-20" })]);

    await createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" });

    expect(mockLockShelterProfiles).toHaveBeenCalledWith(expect.anything(), "org-1", ["user-1"]);
    const order = [
      firstCall(mockLockOrgKeyShare),
      firstCall(mockLockShelterProfiles),
      firstCall(mockTxExecute),
      firstCall(mockAssertEventWritable),
      firstCall(mockForUpdate),
      firstCall(mockTxInsertReturning),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  it("refuses an archived event without inserting", async () => {
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(createSapAssignment("org-1", { userId: "user-1", year: 2027, eventId: "event-a" })).rejects.toThrow(
      "read only",
    );
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("refuses an over-capacity insert while holding the lock", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 2 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    await expect(createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" })).rejects.toThrow(
      ConflictError,
    );
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("does not apply another org's day cap to this organization's assignment", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow()]);

    await expect(createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" })).resolves.toMatchObject({
      id: "assign-1",
    });
    expect(mockTxInsertReturning).toHaveBeenCalledTimes(1);
  });

  it("leaves a date with no day-allocation row uncapped", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow({ arrivalDate: "2026-09-01" })]);

    const result = await createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-09-01" });

    expect(result.id).toBe("assign-1");
    expect(mockForUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("updateSapAssignment", () => {
  it("throws ValidationError when assignmentId is missing", async () => {
    await expect(updateSapAssignment("org-1", "", { sapNumber: "S-1" })).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError on an empty patch instead of writing an unconditional clear", async () => {
    await expect(updateSapAssignment("org-1", "assign-1", {})).rejects.toThrow(ValidationError);
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("only sets the fields present in the patch — omitted fields must not be clobbered to null", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-20" }]);
    mockTxUpdateReturning.mockResolvedValueOnce([assignmentRow({ sapNumber: "S-1" })]);

    await updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" });

    expect(mockTxUpdateSet).toHaveBeenCalledWith("sap_assignments", { sapNumber: "S-1" });
  });

  it("throws NotFoundError when the assignment doesn't exist", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    await expect(updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" })).rejects.toThrow(NotFoundError);
    expect(mockTxUpdateReturning).not.toHaveBeenCalled();
  });

  it("translates a unique-violation (reused SAP number) into a ConflictError", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-20" }]);
    mockTxUpdateReturning.mockRejectedValueOnce({ code: "23505" });
    await expect(updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" })).rejects.toThrow(ConflictError);
  });

  it("rejects moving an assignment onto a full day", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-01" }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 2 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    await expect(updateSapAssignment("org-1", "assign-1", { arrivalDate: "2026-08-20" })).rejects.toThrow(
      ConflictError,
    );
    expect(mockTxUpdateReturning).not.toHaveBeenCalled();
  });

  it("checks the locked row's event after the row and day key, before the update", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: null, eventId: "event-a", arrivalDate: null }]);
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxUpdateReturning.mockResolvedValueOnce([assignmentRow({ arrivalDate: "2026-08-20" })]);

    await updateSapAssignment("org-1", "assign-1", { arrivalDate: "2026-08-20", year: 2027, eventId: "event-a" });

    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    expect(mockLockOrgKeyShare).not.toHaveBeenCalled();
    expect(firstCall(mockForUpdate)).toBeLessThan(firstCall(mockTxExecute));
    expect(firstCall(mockTxExecute)).toBeLessThan(firstCall(mockAssertEventWritable));
    expect(firstCall(mockAssertEventWritable)).toBeLessThan(firstCall(mockTxUpdateSet));
  });

  it("refuses an archived event's assignment without updating", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: null, eventId: "event-a", arrivalDate: null }]);
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(
      updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1", year: 2027, eventId: "event-a" }),
    ).rejects.toThrow("read only");
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("allows moving an assignment when the destination day has room", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-01" }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 5 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);
    mockTxUpdateReturning.mockResolvedValueOnce([assignmentRow({ arrivalDate: "2026-08-20" })]);

    const result = await updateSapAssignment("org-1", "assign-1", { arrivalDate: "2026-08-20" });

    expect(result.arrivalDate).toBe("2026-08-20");
    expect(mockForUpdate).toHaveBeenCalled();
  });
});

describe("deleteSapAssignment", () => {
  it("throws NotFoundError when the lock finds no row, without deleting", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    await expect(deleteSapAssignment("org-1", "assign-1")).rejects.toThrow(NotFoundError);
    expect(mockAssertEventWritable).not.toHaveBeenCalled();
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });

  it("locks the row, checks its event, then deletes, in one transaction", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ eventId: "event-a" }]);

    await expect(deleteSapAssignment("org-1", "assign-1", { eventId: "event-a" })).resolves.toBeUndefined();

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockForUpdate).toHaveBeenCalledWith("update");
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    expect(firstCall(mockForUpdate)).toBeLessThan(firstCall(mockAssertEventWritable));
    expect(firstCall(mockAssertEventWritable)).toBeLessThan(firstCall(mockDeleteWhere));
  });

  it("refuses an archived event's assignment without deleting", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([{ eventId: "event-a" }]);
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(deleteSapAssignment("org-1", "assign-1", { eventId: "event-a" })).rejects.toThrow("read only");
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("deleteSapDayAllocation", () => {
  it("takes the day key, checks the row's event, then deletes", async () => {
    mockTxDayFindFirst.mockResolvedValueOnce({ year: null, eventId: "event-a", accessDate: "2027-08-20" });

    await deleteSapDayAllocation("org-1", "day-1", { eventId: "event-a" });

    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    expect(firstCall(mockTxExecute)).toBeLessThan(firstCall(mockAssertEventWritable));
    expect(firstCall(mockAssertEventWritable)).toBeLessThan(firstCall(mockDeleteWhere));
  });

  it("refuses an archived event's day without deleting", async () => {
    mockTxDayFindFirst.mockResolvedValueOnce({ year: null, eventId: "event-a", accessDate: "2027-08-20" });
    mockAssertEventWritable.mockRejectedValueOnce(new Error("read only"));

    await expect(deleteSapDayAllocation("org-1", "day-1", { eventId: "event-a" })).rejects.toThrow("read only");
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("event scope (ADR-132)", () => {
  const dialect = new PgDialect();
  const whereParams = (call: unknown[]) =>
    dialect.sqlToQuery((call[0] as { where: Parameters<PgDialect["sqlToQuery"]>[0] }).where).params;

  it("reads an event's allocation by event id only, so a same-year event never mixes in", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce({ totalAllocated: 7, notes: null });
    mockSelectWhere.mockResolvedValueOnce([{ assigned: 1 }]);

    const result = await getSapAllocation("org-1", { year: 2027, eventId: "event-a" });

    expect(result).toEqual({ year: 2027, eventId: "event-a", totalAllocated: 7, notes: null, totalAssigned: 1 });
    expect(mockGetActiveYear).not.toHaveBeenCalled();
    const params = whereParams(mockSapAllocationsFindFirst.mock.calls[0]);
    expect(params).toContain("event-a");
    expect(params).not.toContain(2027);
  });

  it("keeps the annual read on event_id IS NULL rows of the year", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    await getSapAllocation("org-1", 2027);
    const query = dialect.sqlToQuery(
      (mockSapAllocationsFindFirst.mock.calls[0][0] as { where: Parameters<PgDialect["sqlToQuery"]>[0] }).where,
    );
    expect(query.params).toContain(2027);
    expect(query.sql).toContain("is null");
  });

  it("keeps a year-scoped annual delete on that year's row, so another year's id 404s", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);
    await expect(deleteSapAssignment("org-1", "assign-1", { year: 2028 })).rejects.toThrow(NotFoundError);
    const query = dialect.sqlToQuery(mockTxWhere.mock.calls[0][0] as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.params).toContain(2028);
    expect(query.sql).toContain("is null");
  });

  it("requires a year label alongside an eventId", async () => {
    await expect(getSapAllocation("org-1", { eventId: "event-a" })).rejects.toThrow(ValidationError);
  });

  it("refuses an event assignment for a member who is not a participant, after the event check", async () => {
    mockTxSelectWhere.mockResolvedValueOnce([]);

    await expect(createSapAssignment("org-1", { userId: "user-1", year: 2027, eventId: "event-a" })).rejects.toThrow(
      NotFoundError,
    );
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
    // FOR KEY SHARE: the lock the insert's participant foreign key takes anyway.
    expect(mockForUpdate).toHaveBeenCalledWith("key share");
    expect(firstCall(mockAssertEventWritable)).toBeLessThan(firstCall(mockForUpdate));
    const params = dialect.sqlToQuery(mockTxWhere.mock.calls[0][0] as Parameters<PgDialect["sqlToQuery"]>[0]).params;
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a", "user-1"]));
  });
});
