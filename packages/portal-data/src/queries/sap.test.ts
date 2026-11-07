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
}));

/**
 * Minimal Drizzle select-chain stub: resolves to `rows` when awaited, and also
 * supports `.for("update")` / `.limit()` (each returns a promise of `rows`).
 */
function selectChain(rows: unknown) {
  const promise = Promise.resolve(rows) as Promise<unknown> & {
    for: () => { limit: () => Promise<unknown> };
    limit: () => Promise<unknown>;
  };
  promise.for = () => {
    mockForUpdate();
    return { limit: () => Promise.resolve(rows) };
  };
  promise.limit = () => Promise.resolve(rows);
  return promise;
}

vi.mock("./active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { __table: "profiles", id: "p.id", orgId: "p.org_id" },
  eventParticipations: {
    __table: "event_participations",
    orgId: "ep.org_id",
    eventId: "ep.event_id",
    profileId: "ep.profile_id",
  },
  sapAllocations: { __table: "sap_allocations", year: "sa.year", eventId: "sa.event_id", orgId: "sa.org_id" },
  sapAssignments: {
    __table: "sap_assignments",
    id: "sas.id",
    orgId: "sas.org_id",
    year: "sas.year",
    arrivalDate: "sas.arrival_date",
  },
  sapDayAllocations: {
    __table: "sap_day_allocations",
    id: "sda.id",
    orgId: "sda.org_id",
    year: "sda.year",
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
            where: () => selectChain(mockTxSelectWhere()),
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
        insert: () => ({ values: () => ({ returning: () => mockTxInsertReturning() }) }),
      };
      return fn(tx);
    },
  },
}));

vi.mock("@playa-os/portal-infra/db/errors", () => ({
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
});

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
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    mockSelectWhere.mockResolvedValueOnce([{ assigned: 0 }]);

    await updateSapAllocation("org-1", { totalAllocated: 10 });

    expect(mockInsertValues).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ orgId: "org-1" }));
  });

  it("inserts when no row exists, and returns the summary without re-validating the active year", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    mockSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    const result = await updateSapAllocation("org-1", { totalAllocated: 10, notes: "test" });

    expect(mockInsertValues).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ totalAllocated: 10 }));
    expect(result).toEqual({ year: 2026, eventId: null, totalAllocated: 10, notes: "test", totalAssigned: 2 });
    // requireActiveSapYear is only called once (up front) — a second call after the
    // write would re-open the race where a year change turns a successful write
    // into a misleading error.
    expect(mockGetActiveYear).toHaveBeenCalledTimes(1);
  });

  it("updates the existing row when it belongs to this org", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce({ orgId: "org-1" });

    await updateSapAllocation("org-1", { totalAllocated: 5 });

    expect(mockUpdateSet).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ totalAllocated: 5 }));
  });

  it("translates a unique-violation race on insert into a ConflictError", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    mockInsertResult.mockRejectedValueOnce({ code: "23505" });

    await expect(updateSapAllocation("org-1", { totalAllocated: 5 })).rejects.toThrow(ConflictError);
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
  it("throws NotFoundError when the member isn't in this org", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(NotFoundError);
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("translates a unique-violation (duplicate member/year or reused SAP number) into a ConflictError", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockTxInsertReturning.mockRejectedValueOnce({ code: "23505" });

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(ConflictError);
  });

  it("creates the assignment without touching the day row when there is no arrival date", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow()]);

    const result = await createSapAssignment("org-1", { userId: "user-1" });

    expect(result.id).toBe("assign-1");
    // No arrival date → nothing to lock or capacity-check.
    expect(mockTxSelectWhere).not.toHaveBeenCalled();
    expect(mockForUpdate).not.toHaveBeenCalled();
  });

  it("locks the day row before inserting and creates when slots remain", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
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

  it("refuses an over-capacity insert while holding the lock", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockTxSelectWhere.mockResolvedValueOnce([{ id: "day-1", orgId: "org-1", slotsAvailable: 2 }]);
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    await expect(createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" })).rejects.toThrow(
      ConflictError,
    );
    expect(mockTxInsertReturning).not.toHaveBeenCalled();
  });

  it("does not apply another org's day cap to this organization's assignment", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockTxSelectWhere.mockResolvedValueOnce([]);
    mockTxInsertReturning.mockResolvedValueOnce([assignmentRow()]);

    await expect(createSapAssignment("org-1", { userId: "user-1", arrivalDate: "2026-08-20" })).resolves.toMatchObject({
      id: "assign-1",
    });
    expect(mockTxInsertReturning).toHaveBeenCalledTimes(1);
  });

  it("leaves a date with no day-allocation row uncapped", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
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
  it("throws NotFoundError when nothing was deleted", async () => {
    mockDeleteReturning.mockResolvedValueOnce([]);
    await expect(deleteSapAssignment("org-1", "assign-1")).rejects.toThrow(NotFoundError);
  });

  it("succeeds when a row was deleted", async () => {
    mockDeleteReturning.mockResolvedValueOnce([{ id: "assign-1" }]);
    await expect(deleteSapAssignment("org-1", "assign-1")).resolves.toBeUndefined();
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
    mockDeleteReturning.mockResolvedValueOnce([]);
    await expect(deleteSapAssignment("org-1", "assign-1", { year: 2028 })).rejects.toThrow(NotFoundError);
    const query = dialect.sqlToQuery(mockDeleteWhere.mock.calls[0][0] as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.params).toContain(2028);
    expect(query.sql).toContain("is null");
  });

  it("requires a year label alongside an eventId", async () => {
    await expect(getSapAllocation("org-1", { eventId: "event-a" })).rejects.toThrow(ValidationError);
  });

  it("refuses an event assignment for a member who is not a participant of the event", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockEventParticipationsFindFirst.mockResolvedValueOnce(undefined);

    await expect(createSapAssignment("org-1", { userId: "user-1", year: 2027, eventId: "event-a" })).rejects.toThrow(
      NotFoundError,
    );
    expect(mockTransaction).not.toHaveBeenCalled();
    const params = whereParams(mockEventParticipationsFindFirst.mock.calls[0]);
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a", "user-1"]));
  });
});
