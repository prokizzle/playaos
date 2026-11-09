import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOperationsScope,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockApplyAdminShelterOperation,
  mockInvalidate,
  MockOwnerShelterError,
  table,
  txCalls,
} = vi.hoisted(() => {
  /** A table whose every column is the string `${name}.${column}`. */
  const table = (name: string) =>
    new Proxy({} as Record<string, string>, { get: (_target, col: string) => `${name}.${String(col)}` });
  class MockOwnerShelterError extends Error {
    constructor(
      readonly code: "validation" | "conflict" | "not_found" | "forbidden",
      message: string,
    ) {
      super(message);
    }
  }
  return {
    mockRequireOperationsScope: vi.fn(),
    mockSheltersFindFirst: vi.fn(),
    mockAssignmentsFindFirst: vi.fn(),
    mockApplyAdminShelterOperation: vi.fn(),
    mockInvalidate: {
      adminShelters: vi.fn(),
      adminMemberDetail: vi.fn(),
    },
    MockOwnerShelterError,
    table,
    txCalls: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: mockRequireOperationsScope }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: table("feeAssignments"),
  profiles: table("profiles"),
  shelterAssignments: table("shelterAssignments"),
  shelters: table("shelters"),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: { findFirst: mockSheltersFindFirst },
      shelterAssignments: { findFirst: mockAssignmentsFindFirst },
    },
    // Records each statement the delete's transaction runs, in order.
    transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        select: () => ({
          from: (target: Record<string, string>) => ({
            where: () => ({
              for: (mode: string) => {
                txCalls.push(`select ${target.id.split(".")[0]} for ${mode}`);
                return Promise.resolve([{ id: "shelter-1" }]);
              },
            }),
          }),
        }),
        delete: (target: Record<string, string>) => ({
          where: () => {
            txCalls.push(`delete ${target.id.split(".")[0]}`);
            return Promise.resolve([]);
          },
        }),
      }),
    ),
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
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn(),
  applyUserFeeAssignment: vi.fn(),
}));

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({
  applyAdminShelterOperation: mockApplyAdminShelterOperation,
}));
vi.mock("@playa-os/portal-data/shelters/owner", () => ({ OwnerShelterError: MockOwnerShelterError }));
vi.mock("@playa-os/portal-data/shelters/event-eligibility", () => ({ hasEventShelterEligibility: vi.fn() }));
// playa-0i3qp.11.2.33 PR3 lock helpers: org KEY SHARE, the event's archived check.
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: vi.fn() }));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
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

import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";

import { adminDeleteShelter } from "./actions";

const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
const ANNUAL_RV_2026 = {
  id: "shelter-1",
  ownerUserId: "owner-1",
  shelterType: "rv",
  rvAmperage: 30,
  rvDuesPayerUserId: null,
  eventId: null,
  year: 2026,
};

describe("adminDeleteShelter lock order (playa-0i3qp.11.2.33)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txCalls.length = 0;
    mockRequireOperationsScope.mockReset().mockResolvedValue(ANNUAL);
    mockSheltersFindFirst.mockReset().mockResolvedValue(ANNUAL_RV_2026);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("locks the shelter row before it deletes the add-on fee, as the member edit and delete do", async () => {
    // Act
    const result = await adminDeleteShelter("annual:2026", "shelter-1");

    // Assert: shelter, then fee, then the shelter delete. Fee first could deadlock with a member edit.
    expect(result).toEqual({ success: true, data: undefined });
    expect(txCalls).toEqual(["select shelters for update", "delete feeAssignments", "delete shelters"]);
  });

  it("still locks the shelter first when there is no add-on fee to clean up", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue({ ...ANNUAL_RV_2026, shelterType: "tent", rvAmperage: null });

    // Act
    await adminDeleteShelter("annual:2026", "shelter-1");

    // Assert
    expect(txCalls).toEqual(["select shelters for update", "delete shelters"]);
  });

  it("refuses an event archived after the scope check, after the shelter lock and before any delete", async () => {
    // Arrange: the archive commits between requireOperationsScope and the transaction.
    vi.mocked(assertEventWritable).mockRejectedValueOnce(new Error("This event is archived and read-only"));

    // Act
    const result = await adminDeleteShelter("annual:2026", "shelter-1");

    // Assert: FOR UPDATE on the shelter (a delete), the event check, and no delete at all.
    expect(result).toEqual({ success: false, error: "This event is archived and read-only" });
    expect(txCalls).toEqual(["select shelters for update"]);
  });
});
