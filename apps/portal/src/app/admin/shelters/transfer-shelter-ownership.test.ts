import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOperationsScope,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockApplyAdminShelterOperation,
  mockInvalidate,
  MockOwnerShelterError,
  table,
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
    transaction: vi.fn(() => {
      throw new Error("transfer must delegate to applyAdminShelterOperation");
    }),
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

import { transferShelterOwnership } from "./actions";

const TOKEN = "annual:2026";
const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
const EVENT_A_SCOPE = {
  orgId: "org-1",
  profileId: "admin-1",
  scope: { kind: "event", year: 2026, event: { id: EVENT_A, status: "published" } },
};
const ANNUAL_RV_2026 = {
  id: "shelter-1",
  ownerUserId: "old-owner",
  shelterType: "rv",
  rvAmperage: 30,
  rvDuesPayerUserId: null,
  eventId: null,
  year: 2026,
};
const EVENT_RV = { ...ANNUAL_RV_2026, eventId: EVENT_A, year: null };
const TRANSFER = { action: "transfer", shelterId: "shelter-1", newOwnerUserId: "new-owner" };

describe("transferShelterOwnership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOperationsScope.mockReset().mockResolvedValue(ANNUAL);
    mockSheltersFindFirst.mockReset().mockResolvedValue(ANNUAL_RV_2026);
    mockAssignmentsFindFirst.mockReset().mockResolvedValue({ id: "assignment-2" });
    mockApplyAdminShelterOperation.mockReset().mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("delegates an annual transfer to the shared operation with the scope year, not the clock year", async () => {
    // Arrange: the clock says 2031; the rendered scope is 2026.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: true, data: {} });
    expect(mockApplyAdminShelterOperation).toHaveBeenCalledWith("org-1", TRANSFER, { year: 2026 });
    expect(mockInvalidate.adminShelters).toHaveBeenCalled();
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("new-owner");
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("old-owner");
  });

  it("delegates an event transfer with the event scope and reports no manual-adjustment warning", async () => {
    // Arrange
    mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    mockSheltersFindFirst.mockResolvedValue(EVENT_RV);

    // Act
    const result = await transferShelterOwnership(EVENT_A, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: true, data: {} });
    expect(mockApplyAdminShelterOperation).toHaveBeenCalledWith("org-1", TRANSFER, { year: 2026, eventId: EVENT_A });
  });

  it("aborts with the tier-naming message when the event has no RV tier", async () => {
    // Arrange
    const message = 'No active "rv_30amp" fee tier (RV 30 amp add-on) is configured for Burn 2026.';
    mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    mockSheltersFindFirst.mockResolvedValue(EVENT_RV);
    mockApplyAdminShelterOperation.mockRejectedValue(new MockOwnerShelterError("validation", message));

    // Act
    const result = await transferShelterOwnership(EVENT_A, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: message });
    expect(mockInvalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("maps a conflict from the shared operation, e.g. the new owner already owns a shelter", async () => {
    // Arrange
    mockApplyAdminShelterOperation.mockRejectedValue(
      new MockOwnerShelterError("conflict", "Member already owns a shelter for this year"),
    );

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "Member already owns a shelter for this year" });
  });

  it("maps a not-found from the shared operation to the action's not-found message", async () => {
    // Arrange
    mockApplyAdminShelterOperation.mockRejectedValue(new MockOwnerShelterError("not_found", "Member not found"));

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "Member not found" });
  });

  it("rethrows an unexpected error unchanged", async () => {
    // Arrange
    mockApplyAdminShelterOperation.mockRejectedValue(new Error("connection reset"));

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "connection reset" });
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(undefined);

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockApplyAdminShelterOperation).not.toHaveBeenCalled();
  });

  it("rejects when the target is already the owner", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue({ ...ANNUAL_RV_2026, ownerUserId: "new-owner" });

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "This member is already the shelter owner" });
    expect(mockApplyAdminShelterOperation).not.toHaveBeenCalled();
  });

  it("rejects when the target has no confirmed assignment to this shelter", async () => {
    // Arrange
    mockAssignmentsFindFirst.mockResolvedValue(undefined);

    // Act
    const result = await transferShelterOwnership(TOKEN, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "New owner must be a confirmed member of this shelter" });
    expect(mockApplyAdminShelterOperation).not.toHaveBeenCalled();
  });

  it("refuses another event's shelter as not found", async () => {
    // Arrange
    mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    mockSheltersFindFirst.mockResolvedValue({ ...EVENT_RV, eventId: "6f1e2d3c-4b5a-4968-8776-655443322110" });

    // Act
    const result = await transferShelterOwnership(EVENT_A, "shelter-1", "new-owner");

    // Assert
    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockApplyAdminShelterOperation).not.toHaveBeenCalled();
  });
});
