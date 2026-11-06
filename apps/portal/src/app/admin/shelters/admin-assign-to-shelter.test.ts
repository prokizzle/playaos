import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockAssignmentsFindMany,
  mockInsertValues,
  mockInvalidate,
  mockEligible,
} = vi.hoisted(() => ({
  mockEligible: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockSheltersFindFirst: vi.fn(),
  mockAssignmentsFindFirst: vi.fn(),
  mockAssignmentsFindMany: vi.fn(),
  mockInsertValues: vi.fn(),
  mockInvalidate: { adminShelters: vi.fn(), adminMemberDetail: vi.fn() },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: {},
  shelterAssignments: {
    id: "shelterAssignments.id",
    shelterId: "shelterAssignments.shelterId",
    userId: "shelterAssignments.userId",
    orgId: "shelterAssignments.orgId",
    status: "shelterAssignments.status",
  },
  shelters: { id: "shelters.id", orgId: "shelters.orgId", maxOccupants: "shelters.maxOccupants" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shelters: { findFirst: mockSheltersFindFirst },
      shelterAssignments: { findFirst: mockAssignmentsFindFirst, findMany: mockAssignmentsFindMany },
    },
    insert: () => ({
      values: (values: unknown) => {
        mockInsertValues(values);
        return Promise.resolve(undefined);
      },
    }),
    transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        insert: () => ({
          values: (values: unknown) => {
            mockInsertValues(values);
            return Promise.resolve(undefined);
          },
        }),
      }),
  },
}));

vi.mock("@playa-os/portal-data/shelters/event-eligibility", () => ({ hasEventShelterEligibility: mockEligible }));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { MEMBER_ASSIGNED_TO_SHELTER: "member_assigned_to_shelter" },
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

import { adminAssignToShelter } from "./actions";

describe("adminAssignToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockAssignmentsFindFirst.mockResolvedValue(undefined);
  });

  it("assigns the member when the shelter has room", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2 });
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ success: true });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: "shelter-1", userId: "user-1", status: "confirmed" }),
    );
  });

  it("rejects at capacity without force, and does not insert", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1 });
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({
      success: false,
      error: "This shelter is at capacity (1/1). Call again with force to assign anyway.",
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("bypasses the capacity check and inserts when force is true", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1 });
    // findMany would report at-capacity, but force skips calling it entirely.
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter("shelter-1", "user-1", true);

    expect(result).toEqual({ success: true });
    expect(mockAssignmentsFindMany).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: "shelter-1", userId: "user-1" }),
    );
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a duplicate assignment before checking capacity", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 5 });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "already-assigned" });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ success: false, error: "Member is already assigned to this shelter" });
    expect(mockAssignmentsFindMany).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("assigns into an event shelter only for an eligible participant, carrying the event", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: "event-1" });
    mockAssignmentsFindMany.mockResolvedValue([]);
    mockEligible.mockResolvedValue(true);

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ success: true });
    expect(mockEligible).toHaveBeenCalledWith(expect.anything(), {
      orgId: "org-1",
      eventId: "event-1",
      profileId: "user-1",
    });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1" }));
  });

  it("refuses an ineligible member for an event shelter even with force", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1, eventId: "event-1" });
    mockEligible.mockResolvedValue(false);

    const result = await adminAssignToShelter("shelter-1", "user-1", true);

    expect(result).toEqual({
      success: false,
      error: "Member must be a confirmed, attending participant of this event",
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("does not check event eligibility for an annual shelter", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: null });
    mockAssignmentsFindMany.mockResolvedValue([]);

    await adminAssignToShelter("shelter-1", "user-1");

    expect(mockEligible).not.toHaveBeenCalled();
  });
});
