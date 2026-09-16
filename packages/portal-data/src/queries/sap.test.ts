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
  mockTransaction,
  mockTxDayAllocationFindFirst,
  mockTxSelectWhere,
  mockTxUpdateWhere,
  mockTxInsertReturning,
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
  mockTransaction: vi.fn(),
  mockTxDayAllocationFindFirst: vi.fn(),
  mockTxSelectWhere: vi.fn(),
  mockTxUpdateWhere: vi.fn(),
  mockTxInsertReturning: vi.fn(),
}));

vi.mock("./active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { __table: "profiles", id: "p.id", orgId: "p.org_id" },
  sapAllocations: { __table: "sap_allocations", year: "sa.year", orgId: "sa.org_id" },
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
    delete: () => ({ where: () => ({ returning: () => mockDeleteReturning() }) }),
    transaction: (fn: (tx: unknown) => unknown) => {
      mockTransaction();
      const tx = {
        query: { sapDayAllocations: { findFirst: mockTxDayAllocationFindFirst } },
        select: () => ({ from: () => ({ where: () => mockTxSelectWhere() }) }),
        update: () => ({ set: () => ({ where: () => mockTxUpdateWhere() }) }),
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

import {
  createSapAssignment,
  deleteSapAssignment,
  getSapAllocation,
  requireActiveSapYear,
  updateSapAllocation,
  updateSapAssignment,
  upsertSapDayAllocation,
} from "./sap";

beforeEach(() => {
  vi.clearAllMocks();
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

    expect(result).toEqual({ year: 2026, totalAllocated: 0, notes: null, totalAssigned: 3 });
  });
});

describe("updateSapAllocation", () => {
  it("fails closed when another org already holds the row for this year", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce({ orgId: "org-2" });

    await expect(updateSapAllocation("org-1", { totalAllocated: 10 })).rejects.toThrow(ConflictError);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("inserts when no row exists, and returns the summary without re-validating the active year", async () => {
    mockSapAllocationsFindFirst.mockResolvedValueOnce(undefined);
    mockSelectWhere.mockResolvedValueOnce([{ assigned: 2 }]);

    const result = await updateSapAllocation("org-1", { totalAllocated: 10, notes: "test" });

    expect(mockInsertValues).toHaveBeenCalledWith("sap_allocations", expect.objectContaining({ totalAllocated: 10 }));
    expect(result).toEqual({ year: 2026, totalAllocated: 10, notes: "test", totalAssigned: 2 });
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
  it("fails closed when another org already holds the (year, accessDate) row", async () => {
    mockTxDayAllocationFindFirst.mockResolvedValueOnce({ id: "day-1", orgId: "org-2" });

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-20", slotsAvailable: 5 })).rejects.toThrow(
      ConflictError,
    );
  });

  it("rejects reducing slots below the count already assigned for that day", async () => {
    mockTxDayAllocationFindFirst.mockResolvedValueOnce({ id: "day-1", orgId: "org-1" });
    mockTxSelectWhere.mockResolvedValueOnce([{ assigned: 4 }]);

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-20", slotsAvailable: 2 })).rejects.toThrow(
      ConflictError,
    );
  });

  it("creates a new day allocation when none exists yet", async () => {
    mockTxDayAllocationFindFirst.mockResolvedValueOnce(undefined);
    mockTxInsertReturning.mockResolvedValueOnce([{ id: "day-2" }]);

    const result = await upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 });

    expect(result).toEqual({ id: "day-2", year: 2026, accessDate: "2026-08-21", slotsAvailable: 10, notes: null });
  });

  it("translates a unique-violation race on insert into a ConflictError", async () => {
    mockTxDayAllocationFindFirst.mockResolvedValueOnce(undefined);
    mockTxInsertReturning.mockRejectedValueOnce({ code: "23505" });

    await expect(upsertSapDayAllocation("org-1", { accessDate: "2026-08-21", slotsAvailable: 10 })).rejects.toThrow(
      ConflictError,
    );
  });
});

describe("createSapAssignment", () => {
  it("throws NotFoundError when the member isn't in this org", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(NotFoundError);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("translates a unique-violation (duplicate member/year or reused SAP number) into a ConflictError", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockInsertResult.mockRejectedValueOnce({ code: "23505" });

    await expect(createSapAssignment("org-1", { userId: "user-1" })).rejects.toThrow(ConflictError);
  });

  it("creates the assignment", async () => {
    mockProfilesFindFirst.mockResolvedValueOnce({ id: "user-1" });
    mockInsertResult.mockResolvedValueOnce([
      {
        id: "assign-1",
        userId: "user-1",
        year: 2026,
        sapNumber: null,
        vehicleDescription: null,
        licensePlate: null,
        arrivalDate: null,
        notes: null,
      },
    ]);

    const result = await createSapAssignment("org-1", { userId: "user-1" });

    expect(result.id).toBe("assign-1");
  });
});

describe("updateSapAssignment", () => {
  it("throws ValidationError when assignmentId is missing", async () => {
    await expect(updateSapAssignment("org-1", "", { sapNumber: "S-1" })).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError on an empty patch instead of writing an unconditional clear", async () => {
    await expect(updateSapAssignment("org-1", "assign-1", {})).rejects.toThrow(ValidationError);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("only sets the fields present in the patch — omitted fields must not be clobbered to null", async () => {
    mockUpdateResult.mockResolvedValueOnce([
      {
        id: "assign-1",
        userId: "user-1",
        year: 2026,
        sapNumber: "S-1",
        vehicleDescription: "Existing van",
        licensePlate: "EXIST-1",
        arrivalDate: "2026-08-20",
        notes: "Existing notes",
      },
    ]);

    await updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" });

    expect(mockUpdateSet).toHaveBeenCalledWith("sap_assignments", { sapNumber: "S-1" });
  });

  it("throws NotFoundError when no row matches", async () => {
    mockUpdateResult.mockResolvedValueOnce([]);
    await expect(updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" })).rejects.toThrow(NotFoundError);
  });

  it("translates a unique-violation (reused SAP number) into a ConflictError", async () => {
    mockUpdateResult.mockRejectedValueOnce({ code: "23505" });
    await expect(updateSapAssignment("org-1", "assign-1", { sapNumber: "S-1" })).rejects.toThrow(ConflictError);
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
