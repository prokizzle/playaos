import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockTxUpdateSet,
  mockInvalidate,
  sheltersTable,
  shelterAssignmentsTable,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSheltersFindFirst: vi.fn(),
  mockAssignmentsFindFirst: vi.fn(),
  mockTxUpdateSet: vi.fn(),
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
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: {},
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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: { findFirst: mockSheltersFindFirst },
      shelterAssignments: { findFirst: mockAssignmentsFindFirst },
    },
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      const tx = { update: (table: { __name: string }) => makeUpdateChain(table) };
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
  isRvType: vi.fn(),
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
  });

  it("transfers ownership to a confirmed member and mirrors is_owner on both assignment rows", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "shelter-1", ownerUserId: "old-owner" });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "assignment-2" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: true });
    expect(mockTxUpdateSet.mock.calls).toEqual([
      ["shelters", { ownerUserId: "new-owner" }],
      ["shelterAssignments", { isOwner: false }],
      ["shelterAssignments", { isOwner: true }],
    ]);
    expect(mockInvalidate.adminShelters).toHaveBeenCalled();
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("new-owner");
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("old-owner");
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects when the target is already the owner", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "shelter-1", ownerUserId: "new-owner" });

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "This member is already the shelter owner" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects when the target has no confirmed assignment to this shelter", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "shelter-1", ownerUserId: "old-owner" });
    mockAssignmentsFindFirst.mockResolvedValue(undefined);

    const result = await transferShelterOwnership("shelter-1", "new-owner");

    expect(result).toEqual({ success: false, error: "New owner must be a confirmed member of this shelter" });
    expect(mockTxUpdateSet).not.toHaveBeenCalled();
  });
});
