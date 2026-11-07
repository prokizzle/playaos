import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOperationsScope,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockTxUpdateSet,
  mockTxDeleteWhere,
  mockCalculateMemberFees,
  mockUpdateMemberFees,
  mockApplyUserFeeAssignment,
  mockInvalidate,
  sheltersTable,
  shelterAssignmentsTable,
  feeAssignmentsTable,
} = vi.hoisted(() => {
  /** A table whose every column is the string `${name}.${column}`, tagged with `__name`. */
  const table = (name: string) =>
    new Proxy({ __name: name } as Record<string, string>, {
      get: (target, col: string) => (col in target ? target[col] : `${name}.${String(col)}`),
    });
  return {
    mockRequireOperationsScope: vi.fn(),
    mockSheltersFindFirst: vi.fn(),
    mockAssignmentsFindFirst: vi.fn(),
    mockTxUpdateSet: vi.fn(),
    mockTxDeleteWhere: vi.fn(),
    mockCalculateMemberFees: vi.fn(),
    mockUpdateMemberFees: vi.fn(),
    mockApplyUserFeeAssignment: vi.fn(),
    mockInvalidate: {
      adminShelters: vi.fn(),
      adminMemberDetail: vi.fn(),
    },
    sheltersTable: table("shelters"),
    shelterAssignmentsTable: table("shelterAssignments"),
    feeAssignmentsTable: table("feeAssignments"),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: mockRequireOperationsScope }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: feeAssignmentsTable,
  shelterAssignments: shelterAssignmentsTable,
  shelters: sheltersTable,
}));

function makeUpdateChain(table: { __name: string }) {
  return {
    set: (values: unknown) => {
      mockTxUpdateSet(table.__name, values);
      return { where: () => Promise.resolve(undefined) };
    },
  };
}

function makeDeleteChain(table: { __name: string }) {
  return {
    where: (...args: unknown[]) => {
      mockTxDeleteWhere(table.__name, ...args);
      return Promise.resolve(undefined);
    },
  };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: { findFirst: mockSheltersFindFirst },
      shelterAssignments: { findFirst: mockAssignmentsFindFirst },
    },
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      const tx = {
        update: (table: { __name: string }) => makeUpdateChain(table),
        delete: (table: { __name: string }) => makeDeleteChain(table),
      };
      await fn(tx);
    },
  },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {},
  identifyFromDb: vi.fn(),
  track: vi.fn(() => Promise.resolve()),
}));

vi.mock("@playa-os/portal-data/contracts/shelters", () => ({
  assertValidAssignmentTransition: vi.fn(),
  assertValidMapCoordinates: vi.fn(),
  assertValidShelterUpdate: vi.fn(),
  isDimensionedType: vi.fn(),
  isRvType: (type: string) => type === "rv" || type === "trailer",
  resolveRvAddonFeePayerUserId: (ownerUserId: string | null, rvDuesPayerUserId: string | null) =>
    rvDuesPayerUserId ?? ownerUserId,
  shouldMigrateRvAddonFeeOnOwnershipTransfer: (oldOwnerUserId: string, rvDuesPayerUserId: string | null) =>
    rvDuesPayerUserId == null || rvDuesPayerUserId === oldOwnerUserId,
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: mockCalculateMemberFees,
  updateMemberFees: mockUpdateMemberFees,
  applyUserFeeAssignment: mockApplyUserFeeAssignment,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  NotFoundError: class NotFoundError extends Error {
    constructor(resource: string, id?: string) {
      super(id ? `${resource} not found: ${id}` : `${resource} not found`);
    }
  },
  ValidationError: class ValidationError extends Error {},
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  },
}));

import { transferShelterOwnership } from "./actions";
import { annualRvFeeNotMigrated, EVENT_RV_FEE_NOT_MIGRATED } from "./shelter-scope";

const TOKEN = "annual:2026";
const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
const EVENT_A_SCOPE = {
  orgId: "org-1",
  profileId: "admin-1",
  scope: { kind: "event", year: 2026, event: { id: EVENT_A, status: "published" } },
};

describe("transferShelterOwnership", () => {
  beforeEach(() => {
    // The fee writer bills the clock's year; pin it inside the 2026 scope unless a test moves it.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
    vi.clearAllMocks();
    mockRequireOperationsScope.mockResolvedValue(ANNUAL);
    mockCalculateMemberFees.mockResolvedValue({ feeTierId: "tier-30amp", discountCodeId: null });
    mockUpdateMemberFees.mockResolvedValue(undefined);
    mockApplyUserFeeAssignment.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("transfers ownership to a confirmed member and mirrors is_owner on both assignment rows", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "tent",
      rvAmperage: null,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: true, data: {} });
    expect(mockTxUpdateSet.mock.calls).toEqual([
      ["shelters", { ownerUserId: "new-owner" }],
      ["shelterAssignments", { isOwner: false }],
      ["shelterAssignments", { isOwner: true }],
    ]);
    expect(mockTxDeleteWhere).not.toHaveBeenCalled();
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockInvalidate.adminShelters).toHaveBeenCalled();
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("new-owner");
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("old-owner");
  });

  it("migrates the RV addon fee when the departing owner paid their own dues", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "rv",
      rvAmperage: 30,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: true, data: {} });
    expect(mockTxDeleteWhere).toHaveBeenCalledWith("feeAssignments", expect.anything());
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("new-owner", "rv", 30, null, undefined, { orgId: "org-1" });
    expect(mockApplyUserFeeAssignment).toHaveBeenCalledWith(
      expect.anything(),
      "new-owner",
      "tier-30amp",
      null,
      "addon",
      "org-1",
    );
  });

  it("does not delete the old owner's addon fee when rvAmperage is null (nothing to migrate to)", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "rv",
      rvAmperage: null,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: true, data: {} });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
    expect(mockTxDeleteWhere).not.toHaveBeenCalled();
  });

  it("does not clear rvDuesPayerUserId when rvAmperage is null (nothing to migrate to)", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "rv",
      rvAmperage: null,
      rvDuesPayerUserId: "old-owner",
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: true, data: {} });
    expect(mockTxUpdateSet).toHaveBeenCalledWith("shelters", { ownerUserId: "new-owner" });
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
    expect(mockTxDeleteWhere).not.toHaveBeenCalled();
  });

  it("does not migrate RV addon fees when a third party pays dues", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "rv",
      rvAmperage: 30,
      rvDuesPayerUserId: "payer-3",
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: true, data: {} });
    expect(mockTxDeleteWhere).not.toHaveBeenCalled();
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects when the target is already the owner", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "new-owner",
      shelterType: "tent",
      rvAmperage: null,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    });

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "This member is already the shelter owner" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects when the target has no confirmed assignment to this shelter", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "tent",
      rvAmperage: null,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    });
    mockAssignmentsFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "New owner must be a confirmed member of this shelter" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  describe("event scope (ADR-132)", () => {
    it("skips the RV add-on fee migration on an event shelter and tells the admin to adjust it", async () => {
      mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
      mockSheltersFindFirst.mockResolvedValue({
        id: "shelter-1",
        ownerUserId: "old-owner",
        shelterType: "rv",
        rvAmperage: 30,
        rvDuesPayerUserId: null,
        eventId: EVENT_A,
        year: 2026,
      });
      mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

      const result = await transferShelterOwnership(EVENT_A, "shelter-1", "new-owner");

      expect(result).toEqual({ success: true, data: { feeSyncMessage: EVENT_RV_FEE_NOT_MIGRATED } });
      expect(mockTxUpdateSet).toHaveBeenCalledWith("shelters", { ownerUserId: "new-owner" });
      // The fee writer still bills annual (clock-year) rows: nothing is written or deleted.
      expect(mockCalculateMemberFees).not.toHaveBeenCalled();
      expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
      expect(mockTxDeleteWhere).not.toHaveBeenCalled();
    });

    it("refuses another event's shelter as not found", async () => {
      mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
      mockSheltersFindFirst.mockResolvedValue({
        id: "shelter-1",
        ownerUserId: "old-owner",
        shelterType: "tent",
        rvAmperage: null,
        rvDuesPayerUserId: null,
        eventId: "6f1e2d3c-4b5a-4968-8776-655443322110",
        year: 2026,
      });

      const result = await transferShelterOwnership(EVENT_A, "shelter-1", "new-owner");

      expect(result).toEqual({ success: false, error: "Shelter not found" });
      expect(mockTxUpdateSet).not.toHaveBeenCalled();
    });

    const ANNUAL_RV_2026 = {
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "rv",
      rvAmperage: 30,
      rvDuesPayerUserId: null,
      eventId: null,
      year: 2026,
    };

    it("in the scope year, deletes the old owner's add-on fee for that year's annual rows only", async () => {
      vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
      mockSheltersFindFirst.mockResolvedValue(ANNUAL_RV_2026);
      mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

      const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

      expect(result).toEqual({ success: true, data: {} });
      expect(mockApplyUserFeeAssignment).toHaveBeenCalledTimes(1);
      const [, condition] = mockTxDeleteWhere.mock.calls[0];
      const where = new PgDialect().sqlToQuery(condition);
      expect(where.params).toContain(2026);
      expect(where.sql).toContain("is null");
    });

    it("in next January, moves no fee for last year's RV and tells the admin to adjust it", async () => {
      // The writer would bill 2027 while the delete reaches the 2026 fee: money would move years.
      vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
      mockSheltersFindFirst.mockResolvedValue(ANNUAL_RV_2026);
      mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

      const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

      expect(result).toEqual({ success: true, data: { feeSyncMessage: annualRvFeeNotMigrated(2026) } });
      expect(mockTxUpdateSet).toHaveBeenCalledWith("shelters", { ownerUserId: "new-owner" });
      expect(mockCalculateMemberFees).not.toHaveBeenCalled();
      expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
      expect(mockTxDeleteWhere).not.toHaveBeenCalled();
    });
  });
});
