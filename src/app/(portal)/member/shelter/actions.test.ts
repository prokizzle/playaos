import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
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

// Mock errors module (shelter actions import from @/lib/errors barrel)
vi.mock("@/lib/errors", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
  requireAuth: vi.fn(() => Promise.resolve({ id: "user-123" })),
  unwrap: vi.fn((result: { data: unknown; error: unknown }) => {
    if (result.error) throw result.error;
    return result.data;
  }),
  unwrapMutation: vi.fn((result: { error: { message: string } | null }) => {
    if (result.error) throw new Error(result.error.message);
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

// Supabase mock
const mockFrom = vi.fn();
const mockGetUser = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockFrom,
    }),
  ),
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
  });

  it("creates shelter successfully for tent type", async () => {
    // No existing shelter
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    // Insert shelter
    const mockInsertSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1" },
      error: null,
    });
    // Insert shelter_assignment
    const mockAssignInsert = vi.fn().mockResolvedValue({
      error: null,
    });
    // Profile lookup
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "Test User" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockShelterSingle,
              })),
            })),
          })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: mockInsertSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return { insert: mockAssignInsert };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await createShelter(makeShelterFormData());

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user already has a shelter this year", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "existing-shelter" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockShelterSingle,
              })),
            })),
          })),
        };
      }
      return {};
    });

    const result = await createShelter(makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: "You already have a shelter registered for this year",
    });
  });

  it("calculates RV fees when creating an RV shelter with amperage", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsertSingle = vi.fn().mockResolvedValue({
      data: { id: "rv-shelter-1" },
      error: null,
    });
    const mockAssignInsert = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "RV Owner" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockShelterSingle,
              })),
            })),
          })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: mockInsertSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return { insert: mockAssignInsert };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await createShelter(
      makeShelterFormData({
        shelter_type: "rv",
        rv_length_ft: "30",
        rv_amperage: "30",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: { shelterId: "rv-shelter-1" },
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
  });

  it("joins shelter successfully when capacity available", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        max_occupants: 4,
        shelter_assignments: [{ count: 2 }],
      },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsert = vi.fn().mockResolvedValue({
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockExistingSingle,
              })),
            })),
          })),
          insert: mockInsert,
        };
      }
      return {};
    });

    const result = await joinShelter("shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when shelter is at capacity", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        max_occupants: 2,
        shelter_assignments: [{ count: 2 }],
      },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await joinShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "Shelter is at capacity",
    });
  });

  it("returns error when shelter not found", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await joinShelter("nonexistent");

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("returns error when already assigned to shelter", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        max_occupants: 4,
        shelter_assignments: [{ count: 1 }],
      },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: { id: "assignment-1" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockExistingSingle,
              })),
            })),
          })),
        };
      }
      return {};
    });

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
  });

  it("leaves shelter successfully for non-owner", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: { id: "assign-1", is_owner: false },
    });
    const mockDeleteEq = vi.fn().mockResolvedValue({
      error: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
      delete: vi.fn(() => ({
        eq: mockDeleteEq,
      })),
    });

    const result = await leaveShelter("assign-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when owner tries to leave", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: { id: "assign-1", is_owner: true },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
    });

    const result = await leaveShelter("assign-1");

    expect(result).toEqual({
      success: false,
      error: "Owners cannot leave their shelter",
    });
  });

  it("returns error when assignment not found", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
    });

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
  });

  it("invites user successfully when caller is owner", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        max_occupants: 4,
        shelter_assignments: [{ count: 1 }],
      },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsert = vi.fn().mockResolvedValue({
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockExistingSingle,
              })),
            })),
          })),
          insert: mockInsert,
        };
      }
      return {};
    });

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when caller is not the shelter owner", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "other-user",
        max_occupants: 4,
        shelter_assignments: [{ count: 1 }],
      },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({
      success: false,
      error: "Only the shelter owner can send invitations",
    });
  });

  it("returns error when shelter is at capacity", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        max_occupants: 2,
        shelter_assignments: [{ count: 2 }],
      },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await inviteToShelter("shelter-1", "invitee-1");

    expect(result).toEqual({
      success: false,
      error: "Shelter is at capacity",
    });
  });

  it("returns error when invitee already has an invitation", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        max_occupants: 4,
        shelter_assignments: [{ count: 1 }],
      },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: { id: "existing-1", status: "invited" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockExistingSingle,
              })),
            })),
          })),
        };
      }
      return {};
    });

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
  });

  it("accepts invitation successfully", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: {
        id: "assign-1",
        status: "invited",
        user_id: "user-123",
      },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({
      error: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
      update: vi.fn(() => ({
        eq: mockUpdateEq,
      })),
    });

    const result = await respondToInvite("assign-1", true);

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("declines invitation by deleting assignment", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: {
        id: "assign-1",
        status: "invited",
        user_id: "user-123",
      },
    });
    const mockDeleteEq = vi.fn().mockResolvedValue({
      error: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
      delete: vi.fn(() => ({
        eq: mockDeleteEq,
      })),
    });

    const result = await respondToInvite("assign-1", false);

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("returns error when invitation not found", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
    });

    const result = await respondToInvite("assign-1", true);

    expect(result).toEqual({
      success: false,
      error: "Invitation not found",
    });
  });

  it("returns error when assignment is not a pending invitation", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: {
        id: "assign-1",
        status: "confirmed",
        user_id: "user-123",
      },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockAssignmentSingle,
          })),
        })),
      })),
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
  });

  it("updates shelter successfully when owned by user", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        shelter_type: "tent",
      },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "Test User" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
          update: vi.fn(() => ({
            eq: mockUpdateEq,
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await updateShelter("shelter-1", {
      name: "Updated Tent",
      max_occupants: 3,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user does not own the shelter", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "other-user",
        shelter_type: "tent",
      },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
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
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await updateShelter("shelter-1", {
      name: "X",
    });

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("recalculates fees when updating RV amperage", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        shelter_type: "rv",
      },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "RV Owner" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
          update: vi.fn(() => ({
            eq: mockUpdateEq,
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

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
  });

  it("deletes shelter successfully and notifies admins", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        shelter_type: "tent",
        rv_amperage: null,
        name: "My Tent",
      },
    });
    const mockDeleteEq = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "Test User" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
          delete: vi.fn(() => ({
            eq: mockDeleteEq,
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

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
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: null,
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("returns error when user is not the shelter owner", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "other-user",
        shelter_type: "tent",
        rv_amperage: null,
        name: "Not Mine",
      },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockShelterSingle,
        })),
      })),
    });

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({
      success: false,
      error: "You can only delete your own shelter",
    });
  });

  it("cleans up RV addon fee assignment when deleting RV shelter", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: {
        id: "shelter-1",
        owner_user_id: "user-123",
        shelter_type: "rv",
        rv_amperage: 30,
        name: "My RV",
      },
    });
    const mockDeleteShelterEq = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockDeleteFeeEq3 = vi.fn().mockResolvedValue({
      error: null,
    });
    const mockDeleteFeeEq2 = vi.fn().mockReturnValue({
      eq: mockDeleteFeeEq3,
    });
    const mockDeleteFeeEq1 = vi.fn().mockReturnValue({
      eq: mockDeleteFeeEq2,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { name: "RV Owner" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockShelterSingle,
            })),
          })),
          delete: vi.fn(() => ({
            eq: mockDeleteShelterEq,
          })),
        };
      }
      if (table === "fee_assignments") {
        return {
          delete: vi.fn(() => ({
            eq: mockDeleteFeeEq1,
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await deleteShelter("shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // Verify fee_assignments table was accessed
    expect(mockFrom).toHaveBeenCalledWith("fee_assignments");
  });
});
