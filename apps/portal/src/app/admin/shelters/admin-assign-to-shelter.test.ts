import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOperationsScope,
  mockSheltersFindFirst,
  mockAssignmentsFindFirst,
  mockAssignmentsFindMany,
  mockInsertValues,
  mockInvalidate,
  mockEligible,
} = vi.hoisted(() => ({
  mockEligible: vi.fn(),
  mockRequireOperationsScope: vi.fn(),
  mockSheltersFindFirst: vi.fn(),
  mockAssignmentsFindFirst: vi.fn(),
  mockAssignmentsFindMany: vi.fn(),
  mockInsertValues: vi.fn(),
  mockInvalidate: { adminShelters: vi.fn(), adminMemberDetail: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: mockRequireOperationsScope }));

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
        // lockShelterForWrite: the shelter FOR NO KEY UPDATE, then the event check.
        select: () => ({
          from: () => ({ where: () => ({ for: () => Promise.resolve([{ id: "shelter-1", eventId: null }]) }) }),
        }),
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
// playa-0i3qp.11.2.33 PR3 lock helpers: org KEY SHARE, the event's archived check.
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: vi.fn() }));
vi.mock("@playa-os/portal-data/shelters/profile-lock", () => ({
  lockShelterFeeProfile: vi.fn(),
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: string[]) => new Set(ids)),
}));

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

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  applyUserFeeAssignment: vi.fn(),
  calculateMemberFees: vi.fn(),
}));

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({ applyAdminShelterOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/shelters/owner", () => ({ OwnerShelterError: class extends Error {} }));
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

const TOKEN = "annual:2026";
const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
/** Scope the next call to event-1, as that event's page token would. */
function useEventScope() {
  mockRequireOperationsScope.mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    scope: { kind: "event", year: 2026, event: { id: "event-1", status: "published" } },
  });
}

describe("adminAssignToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOperationsScope.mockResolvedValue(ANNUAL);
    mockAssignmentsFindFirst.mockResolvedValue(undefined);
  });

  it("assigns the member when the shelter has room", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: null, year: 2026 });
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(result).toEqual({ success: true });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: "shelter-1", userId: "user-1", status: "confirmed" }),
    );
  });

  it("assigns a member sent as an uppercase uuid; the lock returns Postgres' lowercase ids (playa-0i3qp.11.2.55)", async () => {
    const { ProfileIdSet } = await import("@playa-os/portal-data/shared/profile-id-set");
    const { lockShelterProfiles } = await vi.importActual<typeof import("@playa-os/portal-data/shelters/profile-lock")>(
      "@playa-os/portal-data/shelters/profile-lock",
    );
    const { lockShelterProfiles: mockLock } = await import("@playa-os/portal-data/shelters/profile-lock");
    const id = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    vi.mocked(mockLock).mockResolvedValueOnce(
      new ProfileIdSet([id]) as Awaited<ReturnType<typeof lockShelterProfiles>>,
    );
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: null, year: 2026 });
    mockAssignmentsFindMany.mockResolvedValue([]);

    expect(await adminAssignToShelter(TOKEN, "shelter-1", id.toUpperCase())).toEqual({ success: true });
  });

  it("rejects at capacity without force, and does not insert", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1, eventId: null, year: 2026 });
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(result).toEqual({
      success: false,
      error: "This shelter is at capacity (1/1). Call again with force to assign anyway.",
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("bypasses the capacity check and inserts when force is true", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1, eventId: null, year: 2026 });
    // findMany would report at-capacity, but force skips calling it entirely.
    mockAssignmentsFindMany.mockResolvedValue([{ id: "existing-assignment" }]);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1", true);

    expect(result).toEqual({ success: true });
    expect(mockAssignmentsFindMany).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: "shelter-1", userId: "user-1" }),
    );
  });

  it("rejects when the shelter does not exist in the caller's org", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a duplicate assignment before checking capacity", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 5, eventId: null, year: 2026 });
    mockAssignmentsFindFirst.mockResolvedValue({ id: "already-assigned" });

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(result).toEqual({ success: false, error: "Member is already assigned to this shelter" });
    expect(mockAssignmentsFindMany).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("assigns into an event shelter only for an eligible participant, carrying the event", async () => {
    useEventScope();
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: "event-1", year: 2026 });
    mockAssignmentsFindMany.mockResolvedValue([]);
    mockEligible.mockResolvedValue(true);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(result).toEqual({ success: true });
    expect(mockEligible).toHaveBeenCalledWith(expect.anything(), {
      orgId: "org-1",
      eventId: "event-1",
      profileId: "user-1",
    });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1" }));
  });

  it("refuses an ineligible member for an event shelter even with force", async () => {
    useEventScope();
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 1, eventId: "event-1", year: 2026 });
    mockEligible.mockResolvedValue(false);

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1", true);

    expect(result).toEqual({
      success: false,
      error: "Member must be a confirmed, attending participant of this event",
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("does not check event eligibility for an annual shelter", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: null, year: 2026 });
    mockAssignmentsFindMany.mockResolvedValue([]);

    await adminAssignToShelter(TOKEN, "shelter-1", "user-1");

    expect(mockEligible).not.toHaveBeenCalled();
  });

  it("keeps the annual token off an event shelter", async () => {
    mockSheltersFindFirst.mockResolvedValue({ maxOccupants: 2, eventId: "event-1", year: 2026 });

    const result = await adminAssignToShelter(TOKEN, "shelter-1", "user-1", true);

    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockEligible).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
