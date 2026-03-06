import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    SHELTER_CREATED: "Shelter Created",
    SHELTER_JOINED: "Shelter Joined",
    SHELTER_LEFT: "Shelter Left",
    SHELTER_INVITE_SENT: "Shelter Invite Sent",
    SHELTER_INVITE_RESPONDED: "Shelter Invite Responded",
    SHELTER_UPDATED: "Shelter Updated",
    SHELTER_DELETED: "Shelter Deleted",
  },
  track: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberShelter: vi.fn(),
  },
}));

// Mock shelter contracts
vi.mock("@/lib/contracts/shelters", () => ({
  assertValidShelterData: vi.fn(),
  assertValidShelterUpdate: vi.fn(),
  isRvType: vi.fn((type: string) => type === "rv" || type === "trailer"),
  isDimensionedType: vi.fn((type: string) => ["shiftpod", "tent", "hexayurt", "car", "truck", "van"].includes(type)),
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
}));

// Mock notifications
vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

// Mock fee calculator
vi.mock("@/lib/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn(() =>
    Promise.resolve({
      feeTierId: "tier-1",
      finalAmount: 150,
      discountCodeId: null,
    }),
  ),
  updateMemberFees: vi.fn(() => Promise.resolve()),
}));

// Mock errors module
vi.mock("@/lib/errors", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
  ConflictError: class ConflictError extends Error {
    constructor(m: string) {
      super(m);
      this.name = "ConflictError";
    }
  },
  NotFoundError: class NotFoundError extends Error {
    constructor(m: string) {
      super(m);
      this.name = "NotFoundError";
    }
  },
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    clerkUserId: "clerk-user-123",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "user@test.com",
  }),
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateWhere = vi.fn();
const mockDeleteWhere = vi.fn();
const mockSelectFrom = vi.fn();

// biome-ignore lint/suspicious/noExplicitAny: mock chain builder
function makeSelectChain(result: unknown): any {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder
  const chain: Record<string, any> = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => Promise.resolve(result));
  chain.leftJoin = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => Promise.resolve(result));
  return chain;
}

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      shelters: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      shelterAssignments: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return { returning: mockInsertReturning };
      },
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          mockUpdateWhere(...args);
          return Promise.resolve();
        },
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => {
        mockDeleteWhere(...args);
        return Promise.resolve();
      },
    }),
    select: vi.fn(() => {
      const result = [{ count: 1 }];
      return makeSelectChain(result);
    }),
  },
}));

import { invalidate } from "@/lib/cache";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";

import {
  createShelter,
  deleteShelter,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  respondToInvite,
  updateShelter,
} from "./actions";

// ---------------------------------------------------------------------------
// Helper: build FormData for createShelter
// ---------------------------------------------------------------------------
function makeShelterFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("shelter_type", overrides.shelter_type ?? "tent");
  fd.set("name", overrides.name ?? "My Tent");
  fd.set("max_occupants", overrides.max_occupants ?? "2");
  fd.set("needs_power", overrides.needs_power ?? "false");
  fd.set("needs_pumping", overrides.needs_pumping ?? "false");
  if (overrides.rv_length_ft) fd.set("rv_length_ft", overrides.rv_length_ft);
  if (overrides.rv_amperage) fd.set("rv_amperage", overrides.rv_amperage);
  if (overrides.shelter_description) fd.set("shelter_description", overrides.shelter_description);
  return fd;
}

// ---------------------------------------------------------------------------
// createShelter
// ---------------------------------------------------------------------------
describe("createShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "shelter-1" }]);
    mockInsertValues.mockReturnValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("creates shelter successfully for tent type", async () => {
    // No existing shelter
    mockFindFirst
      .mockResolvedValueOnce(null)      // existing shelter check
      .mockResolvedValueOnce({ name: "Test User" }); // profile lookup

    const result = await createShelter(makeShelterFormData());

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user already has a shelter this year", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-shelter" }); // existing shelter found

    const result = await createShelter(makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: "You already have a shelter registered for this year",
    });
  });

  it("calculates RV fees when creating an RV shelter with amperage", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null)      // no existing shelter
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    const result = await createShelter(
      makeShelterFormData({
        shelter_type: "rv",
        rv_length_ft: "30",
        rv_amperage: "30",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(calculateMemberFees).toHaveBeenCalledWith("user-123", "rv", 30, null);
    expect(updateMemberFees).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// joinShelter
// ---------------------------------------------------------------------------
describe("joinShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
  });

  it("joins shelter successfully when capacity available", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 2 }]),
      })),
    } as never);

    // shelter found, not already assigned
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", maxOccupants: 4 }) // shelter lookup
      .mockResolvedValueOnce(null); // no existing assignment

    const result = await joinShelter("shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when shelter is at capacity", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 2 }]),
      })),
    } as never);

    mockFindFirst.mockResolvedValueOnce({ id: "shelter-1", maxOccupants: 2 }); // shelter at capacity

    const result = await joinShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "Shelter is at capacity",
    });
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // shelter not found

    const result = await joinShelter("nonexistent");

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("returns error when already assigned to shelter", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 1 }]),
      })),
    } as never);

    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", maxOccupants: 4 }) // shelter found with capacity
      .mockResolvedValueOnce({ id: "assignment-1" }); // already assigned

    const result = await joinShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "Already assigned to this shelter",
    });
  });
});

// ---------------------------------------------------------------------------
// leaveShelter
// ---------------------------------------------------------------------------
describe("leaveShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("leaves shelter successfully for non-owner", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "assign-1", isOwner: false });

    const result = await leaveShelter("assign-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when owner tries to leave", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "assign-1", isOwner: true });

    const result = await leaveShelter("assign-1");

    expect(result).toEqual({
      success: false,
      error: "Owners cannot leave their shelter",
    });
  });

  it("returns error when assignment not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await leaveShelter("assign-1");

    expect(result).toEqual({
      success: false,
      error: "Assignment not found",
    });
  });
});

// ---------------------------------------------------------------------------
// inviteToShelter
// ---------------------------------------------------------------------------
describe("inviteToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
  });

  it("invites user successfully when caller is owner", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 1 }]),
      })),
    } as never);

    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", maxOccupants: 4 }) // shelter
      .mockResolvedValueOnce(null); // no existing assignment for invitee

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when caller is not the shelter owner", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "other-user",
      maxOccupants: 4,
    });

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({
      success: false,
      error: "Only the shelter owner can send invitations",
    });
  });

  it("returns error when shelter is at capacity", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 2 }]),
      })),
    } as never);

    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-123",
      maxOccupants: 2,
    });

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({
      success: false,
      error: "Shelter is at capacity",
    });
  });

  it("returns error when invitee already has an invitation", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([{ count: 1 }]),
      })),
    } as never);

    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", maxOccupants: 4 })
      .mockResolvedValueOnce({ id: "existing-1", status: "invited" }); // already invited

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({
      success: false,
      error: "Already invited",
    });
  });
});

// ---------------------------------------------------------------------------
// respondToInvite
// ---------------------------------------------------------------------------
describe("respondToInvite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("accepts invitation successfully", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "assign-1",
      status: "invited",
      userId: "user-123",
    });

    const result = await respondToInvite("assign-1", true);

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("declines invitation by deleting assignment", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "assign-1",
      status: "invited",
      userId: "user-123",
    });

    const result = await respondToInvite("assign-1", false);

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(mockDeleteWhere).toHaveBeenCalled();
  });

  it("returns error when invitation not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await respondToInvite("assign-1", true);

    expect(result).toEqual({
      success: false,
      error: "Invitation not found",
    });
  });

  it("returns error when assignment is not a pending invitation", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "assign-1",
      status: "confirmed",
      userId: "user-123",
    });

    const result = await respondToInvite("assign-1", true);

    expect(result).toEqual({
      success: false,
      error: "This is not a pending invitation",
    });
  });
});

// ---------------------------------------------------------------------------
// updateShelter
// ---------------------------------------------------------------------------
describe("updateShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates shelter successfully when owned by user", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "Test User" }); // profile

    const result = await updateShelter("shelter-1", {
      name: "Updated Tent",
      max_occupants: 3,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user does not own the shelter", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
    });

    const result = await updateShelter("shelter-1", {
      name: "Hacked",
    });

    expect(result).toEqual({
      success: false,
      error: "You can only edit your own shelter",
    });
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateShelter("shelter-1", {
      name: "X",
    });

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("recalculates fees when updating RV amperage", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "rv" })
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    await updateShelter("shelter-1", {
      rv_amperage: 50,
      rv_length_ft: 35,
    });

    expect(calculateMemberFees).toHaveBeenCalledWith("user-123", "rv", 50, null);
    expect(updateMemberFees).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// deleteShelter
// ---------------------------------------------------------------------------
describe("deleteShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("deletes shelter successfully and notifies admins", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: "My Tent",
      })
      .mockResolvedValueOnce({ name: "Test User" }); // profile

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        memberName: "Test User",
        changeType: "Shelter",
      }),
    );
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: expect.stringContaining("Shelter"),
    });
  });

  it("returns error when user is not the shelter owner", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
      rvAmperage: null,
      name: "Not Mine",
    });

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "You can only delete your own shelter",
    });
  });

  it("cleans up RV addon fee assignment when deleting RV shelter", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "rv",
        rvAmperage: 30,
        name: "My RV",
      })
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // delete was called (for fee cleanup + shelter)
    expect(mockDeleteWhere).toHaveBeenCalled();
  });
});
