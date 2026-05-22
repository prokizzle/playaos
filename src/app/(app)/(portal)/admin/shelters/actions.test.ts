import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// --- Drizzle mock helpers ---
const mockInsertValues = vi.fn();
const mockDeleteWhere = vi.fn();
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();
const mockFindFirst = vi.fn();

vi.mock("@/lib/drizzle", () => {
  const dbMock = {
    insert: () => ({ values: mockInsertValues }),
    delete: () => ({ where: mockDeleteWhere }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: mockUpdateWhere };
      },
    }),
    query: {
      shelterAssignments: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      shelters: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    transaction: async (fn: (tx: typeof dbMock) => Promise<unknown>) => fn(dbMock),
  };
  return { db: dbMock };
});

vi.mock("@/lib/auth/clerk", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminShelters: vi.fn() },
}));

vi.mock("@/lib/contracts/shelters", () => ({
  assertValidAssignmentTransition: vi.fn(),
  assertValidMapCoordinates: vi.fn(),
  assertValidShelterUpdate: vi.fn(),
  isRvType: vi.fn((type: string) => ["rv", "trailer", "fifth_wheel"].includes(type)),
  isDimensionedType: vi.fn((type: string) => ["shiftpod", "tent", "hexayurt", "car", "truck", "van"].includes(type)),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    SHELTER_ASSIGNMENT_REMOVED: "Shelter Assignment Removed",
    MEMBER_ASSIGNED_TO_SHELTER: "Member Assigned to Shelter",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

import { identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidShelterUpdate } from "@/lib/contracts/shelters";

import {
  adminAssignToShelter,
  adminDeleteShelter,
  approveShelterAssignment,
  clearShelterPlacement,
  removeShelterAssignment,
  updateShelter,
  updateShelterPlacement,
} from "./actions";

describe("approveShelterAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates assignment status to confirmed and invalidates cache", async () => {
    mockFindFirst.mockResolvedValueOnce({ status: "pending" });
    const result = await approveShelterAssignment("assignment-1");

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ status: "confirmed" });
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("returns error when assignment is not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await approveShelterAssignment("missing-assignment");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not found");
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("removeShelterAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes assignment and tracks removal when userId exists", async () => {
    mockFindFirst.mockResolvedValueOnce({ userId: "user-1" });

    const result = await removeShelterAssignment("assignment-1");

    expect(result.success).toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("user-1");
    expect(track).toHaveBeenCalledWith("user-1", "Shelter Assignment Removed", { assignmentId: "assignment-1" });
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("skips tracking when assignment has no userId", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await removeShelterAssignment("assignment-1");

    expect(result.success).toBe(true);
    expect(identifyFromDb).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });
});

describe("updateShelterPlacement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shelter map coordinates", async () => {
    const result = await updateShelterPlacement("shelter-1", 10, 20);

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ mapX: 10, mapY: 20 });
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });
});

describe("clearShelterPlacement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("clears shelter map coordinates", async () => {
    const result = await clearShelterPlacement("shelter-1");

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ mapX: null, mapY: null });
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });
});

describe("adminAssignToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue([]);
  });

  it("assigns member to shelter when not already assigned", async () => {
    // findFirst returns null (no existing assignment)
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shelterId: "shelter-1",
        userId: "user-1",
        isOwner: false,
        status: "confirmed",
        orgId: "org-1",
      }),
    );
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("user-1");
  });

  it("returns error when member is already assigned", async () => {
    // findFirst returns an existing assignment
    mockFindFirst.mockResolvedValueOnce({ id: "existing-assignment" });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member is already assigned to this shelter");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

describe("updateShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shelter with validated data for RV type", async () => {
    // First findFirst: get shelter type
    mockFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      // Second findFirst: get owner after update
      .mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const data = {
      name: "My RV",
      max_occupants: 2,
      rv_length_ft: 30,
      rv_amperage: 30,
    };

    const result = await updateShelter("shelter-1", data);

    expect(result.success).toBe(true);
    expect(assertValidShelterUpdate).toHaveBeenCalledWith("rv", data);
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("owner-1");
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shelter not found");
  });

  it("includes dimension fields for dimensioned shelter types", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "tent" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const data = {
      name: "My Tent",
      max_occupants: 4,
      shelter_length_ft: 10,
      shelter_width_ft: 8,
      shelter_height_ft: 6,
    };

    const result = await updateShelter("shelter-1", data);

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        shelterLengthFt: "10",
        shelterWidthFt: "8",
        shelterHeightFt: "6",
      }),
    );
  });

  it("includes needs_power/needs_pumping for vehicle types", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "van" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const data = {
      name: "Van Life",
      max_occupants: 2,
      needs_power: true,
      needs_pumping: false,
    };

    const result = await updateShelter("shelter-1", data);

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        needsPower: true,
        needsPumping: false,
      }),
    );
  });

  it("includes shelter_description for other type", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "other" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const data = {
      name: "Custom",
      max_occupants: 1,
      shelter_description: "A custom shelter",
    };

    const result = await updateShelter("shelter-1", data);

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        shelterDescription: "A custom shelter",
      }),
    );
  });

  it("skips identify when no ownerUserId after update", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "tent" }).mockResolvedValueOnce(null);

    const result = await updateShelter("shelter-1", { name: "Test", max_occupants: 1 });

    expect(result.success).toBe(true);
    expect(identifyFromDb).not.toHaveBeenCalled();
  });

  it("returns error when validation fails", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "rv" });

    (assertValidShelterUpdate as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error("RV length is required");
    });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("RV length is required");
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("uses generic 'Validation failed' message when non-Error is thrown by validation", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "tent" });

    (assertValidShelterUpdate as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw "string error";
    });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Validation failed");
  });

  it("stores null name when name is empty string", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "tent" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const result = await updateShelter("shelter-1", { name: "", max_occupants: 2 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        name: null,
      }),
    );
  });

  it("defaults maxOccupants to 1 when max_occupants is zero/falsy", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "tent" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const result = await updateShelter("shelter-1", { name: "Minimal", max_occupants: 0 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        maxOccupants: 1,
      }),
    );
  });

  it("defaults needs_power and needs_pumping to false when undefined for car type", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "car" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const result = await updateShelter("shelter-1", { name: "Car Camp", max_occupants: 2 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        needsPower: false,
        needsPumping: false,
      }),
    );
  });

  it("defaults shelter_description to null when undefined for other type", async () => {
    mockFindFirst.mockResolvedValueOnce({ shelterType: "other" }).mockResolvedValueOnce({ ownerUserId: "owner-1" });

    const result = await updateShelter("shelter-1", { name: "Other Shelter", max_occupants: 1 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        shelterDescription: null,
      }),
    );
  });
});

describe("adminDeleteShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes shelter and invalidates cache", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "owner-1",
      shelterType: "tent",
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result.success).toBe(true);
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await adminDeleteShelter("shelter-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shelter not found");
  });

  it("cleans up RV fee assignments before deleting", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "owner-1",
      shelterType: "rv",
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result.success).toBe(true);
    // delete called twice: once for fee_assignments, once for shelters
    expect(mockDeleteWhere).toHaveBeenCalledTimes(2);
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });
});
