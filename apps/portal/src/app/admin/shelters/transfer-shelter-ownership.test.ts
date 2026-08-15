import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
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
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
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
  sheltersTable: { id: "shelters.id", __name: "shelters" },
  shelterAssignmentsTable: {
    shelterId: "shelterAssignments.shelterId",
    userId: "shelterAssignments.userId",
    __name: "shelterAssignments",
  },
  feeAssignmentsTable: { __name: "feeAssignments" },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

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
      await fn();
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  },
}));

import { transferShelterOwnership } from "./actions";

describe("transferShelterOwnership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockCalculateMemberFees.mockResolvedValue({ feeTierId: "tier-30amp", discountCodeId: null });
    mockUpdateMemberFees.mockResolvedValue(undefined);
    mockApplyUserFeeAssignment.mockResolvedValue(undefined);
  });

  it("transfers ownership to a confirmed member and mirrors is_owner on both assignment rows", async () => {
    mockSheltersFindFirst.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "old-owner",
      shelterType: "tent",
      rvAmperage: null,
      rvDuesPayerUserId: null,
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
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
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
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
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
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
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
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
    });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
    expect(mockTxDeleteWhere).not.toHaveBeenCalled();
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership("shelter-1", "new-owner");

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
    });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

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
    });
    mockAssignmentsFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "New owner must be a confirmed member of this shelter" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });
});
