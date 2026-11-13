import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/playaos/request", async () => {
  const { buildMemberShelterOperations } = await import("@/lib/playaos/domains/member-shelters");
  const { requireAuth } = await import("@/lib/errors");
  return {
    requirePlayaosMember: async () => ({
      member: await requireAuth(),
      domains: {
        shelters: buildMemberShelterOperations(() => {
          throw new Error("REST touched");
        }, "legacy"),
      },
    }),
  };
});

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
  normalizeShelterUpdateForValidation: vi.fn((_type: string, _currentData: unknown, data: unknown) => data),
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
  ValidationError: class ValidationError extends Error {
    constructor(m: string) {
      super(m);
      this.name = "ValidationError";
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
  listShelterInviteCandidates,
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
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: null,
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
                order: vi.fn(() => ({
                  limit: vi.fn(() => ({
                    maybeSingle: mockShelterMaybeSingle,
                  })),
                })),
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

    const result = await createShelter(undefined, makeShelterFormData());

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user already has a shelter this year", async () => {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: "existing-shelter" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn(() => ({
                    maybeSingle: mockShelterMaybeSingle,
                  })),
                })),
              })),
            })),
          })),
        };
      }
      return {};
    });

    const result = await createShelter(undefined, makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: "You already have a shelter registered for this year",
    });
  });

  it("returns error when shelter lookup fails", async () => {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "unexpected database error", code: "XXXXX" },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn(() => ({
                    maybeSingle: mockShelterMaybeSingle,
                  })),
                })),
              })),
            })),
          })),
        };
      }
      return {};
    });

    const result = await createShelter(undefined, makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: "unexpected database error",
    });
  });

  it("calculates RV fees when creating an RV shelter with amperage", async () => {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: null,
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
                order: vi.fn(() => ({
                  limit: vi.fn(() => ({
                    maybeSingle: mockShelterMaybeSingle,
                  })),
                })),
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
      undefined,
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

    const result = await joinShelter(undefined, "shelter-1");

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

    const result = await joinShelter(undefined, "shelter-1");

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

    const result = await joinShelter(undefined, "nonexistent");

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

    const result = await joinShelter(undefined, "shelter-1");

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

    const result = await leaveShelter(undefined, "assign-1");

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

    const result = await leaveShelter(undefined, "assign-1");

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

    const result = await leaveShelter(undefined, "assign-1");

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

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");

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

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");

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

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");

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

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");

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

    const result = await respondToInvite(undefined, "assign-1", true);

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

    const result = await respondToInvite(undefined, "assign-1", false);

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

    const result = await respondToInvite(undefined, "assign-1", true);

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

    const result = await respondToInvite(undefined, "assign-1", true);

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

    const result = await updateShelter(undefined, "shelter-1", {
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

    const result = await updateShelter(undefined, "shelter-1", {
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

    const result = await updateShelter(undefined, "shelter-1", {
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

    await updateShelter(undefined, "shelter-1", {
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

    const result = await deleteShelter(undefined, "shelter-1");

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

    const result = await deleteShelter(undefined, "shelter-1");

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

    const result = await deleteShelter(undefined, "shelter-1");

    expect(result).toEqual({
      success: false,
      error: "You can only delete your own shelter",
    });
  });

  it("returns error when shelter delete fails", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", owner_user_id: "user-123", shelter_type: "tent", rv_amperage: null, name: "My Tent" },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ single: mockShelterSingle })),
          })),
          delete: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: { message: "Delete failed" } }),
          })),
        };
      }
      return {};
    });

    const result = await deleteShelter(undefined, "shelter-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Delete failed");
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

    const result = await deleteShelter(undefined, "shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // Verify fee_assignments table was accessed
    expect(mockFrom).toHaveBeenCalledWith("fee_assignments");
  });
});

// ---------------------------------------------------------------------------
// createShelter — additional branches
// ---------------------------------------------------------------------------
describe("createShelter — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("defaults maxOccupants to 1 when field is missing from FormData", async () => {
    const fd = new FormData();
    fd.set("shelter_type", "tent");
    // no max_occupants → parseInt(null) = NaN → || 1

    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsertSingle = vi.fn().mockResolvedValue({ data: { id: "shelter-x" }, error: null });
    const mockAssignInsert = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: { name: "User" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({ limit: vi.fn(() => ({ maybeSingle: mockShelterMaybeSingle })) })),
              })),
            })),
          })),
          insert: vi.fn(() => ({ select: vi.fn(() => ({ single: mockInsertSingle })) })),
        };
      }
      if (table === "shelter_assignments") return { insert: mockAssignInsert };
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });

    const result = await createShelter(undefined, fd);
    expect(result.success).toBe(true);
  });

  it("returns error on unique constraint violation (23505 race condition)", async () => {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsertSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "23505", message: "duplicate key" },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({ limit: vi.fn(() => ({ maybeSingle: mockShelterMaybeSingle })) })),
              })),
            })),
          })),
          insert: vi.fn(() => ({ select: vi.fn(() => ({ single: mockInsertSingle })) })),
        };
      }
      return {};
    });

    const result = await createShelter(undefined, makeShelterFormData());
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("You already have a shelter registered for this year");
  });

  it("uses 'A member' fallback when profile name is not available", async () => {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsertSingle = vi.fn().mockResolvedValue({ data: { id: "shelter-y" }, error: null });
    const mockAssignInsert = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: null, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({ limit: vi.fn(() => ({ maybeSingle: mockShelterMaybeSingle })) })),
              })),
            })),
          })),
          insert: vi.fn(() => ({ select: vi.fn(() => ({ single: mockInsertSingle })) })),
        };
      }
      if (table === "shelter_assignments") return { insert: mockAssignInsert };
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });

    const result = await createShelter(undefined, makeShelterFormData());
    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });
});

// ---------------------------------------------------------------------------
// joinShelter — additional branches
// ---------------------------------------------------------------------------
describe("joinShelter — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles shelter with no shelter_assignments array (count defaults to 0)", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", max_occupants: 4, shelter_assignments: [] },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockExistingSingle })) })) })),
          insert: mockInsert,
        };
      }
      return {};
    });

    const result = await joinShelter(undefined, "shelter-1");
    expect(result.success).toBe(true);
  });

  it("handles null max_occupants (defaults to 1)", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", max_occupants: null, shelter_assignments: [{ count: 1 }] },
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      return {};
    });

    const result = await joinShelter(undefined, "shelter-1");
    // count=1 >= maxOccupants=1 → at capacity
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("capacity");
  });

  it("returns error when insert into shelter_assignments fails", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", max_occupants: 4, shelter_assignments: [{ count: 1 }] },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: { message: "Insert failed" } });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockExistingSingle })) })) })),
          insert: mockInsert,
        };
      }
      return {};
    });

    const result = await joinShelter(undefined, "shelter-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
  });
});

// ---------------------------------------------------------------------------
// leaveShelter — additional branches
// ---------------------------------------------------------------------------
describe("leaveShelter — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when delete fails", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({ data: { id: "assign-1", is_owner: false } });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockAssignmentSingle })) })) })),
      delete: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "Delete error" } }),
      })),
    });

    const result = await leaveShelter(undefined, "assign-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Delete error");
  });
});

// ---------------------------------------------------------------------------
// inviteToShelter — additional branches
// ---------------------------------------------------------------------------
describe("inviteToShelter — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when shelter not found", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({ data: null });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
    });

    const result = await inviteToShelter(undefined, "nonexistent", "invitee-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not found");
  });

  it("returns 'Already assigned' error when invitee is confirmed (not invited)", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", owner_user_id: "user-123", max_occupants: 4, shelter_assignments: [{ count: 1 }] },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: { id: "existing-1", status: "confirmed" },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockExistingSingle })) })) })),
        };
      }
      return {};
    });

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("Already assigned to this shelter");
  });

  it("returns error when insert into shelter_assignments fails", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "shelter-1", owner_user_id: "user-123", max_occupants: 4, shelter_assignments: [{ count: 1 }] },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: { message: "Insert failed" } });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockExistingSingle })) })) })),
          insert: mockInsert,
        };
      }
      return {};
    });

    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
  });
});

// ---------------------------------------------------------------------------
// respondToInvite — additional branches
// ---------------------------------------------------------------------------
describe("respondToInvite — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when accept update fails", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: { id: "assign-1", status: "invited", user_id: "user-123" },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockAssignmentSingle })) })) })),
      update: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "Update failed" } }),
      })),
    });

    const result = await respondToInvite(undefined, "assign-1", true);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });

  it("returns error when decline delete fails", async () => {
    const mockAssignmentSingle = vi.fn().mockResolvedValue({
      data: { id: "assign-1", status: "invited", user_id: "user-123" },
    });

    mockFrom.mockReturnValue({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockAssignmentSingle })) })) })),
      delete: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "Delete failed" } }),
      })),
    });

    const result = await respondToInvite(undefined, "assign-1", false);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Delete failed");
  });
});

// ---------------------------------------------------------------------------
// updateShelter — additional branches
// ---------------------------------------------------------------------------
describe("updateShelter — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  function makeShelterMock(shelterType: string, overrides: Record<string, unknown> = {}) {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "s-1", owner_user_id: "user-123", shelter_type: shelterType, ...overrides },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: { name: "User" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });
  }

  it("sets name to null when empty string is provided", async () => {
    makeShelterMock("tent");
    const result = await updateShelter(undefined, "s-1", { name: "" });
    expect(result.success).toBe(true);
  });

  it("updates dimensioned shelter (shiftpod) with dimension fields", async () => {
    makeShelterMock("shiftpod");
    const result = await updateShelter(undefined, "s-1", {
      shelter_length_ft: 10,
      shelter_width_ft: 8,
      shelter_height_ft: 7,
    });
    expect(result.success).toBe(true);
  });

  it("updates car shelter needs_power and needs_pumping", async () => {
    makeShelterMock("car");
    const result = await updateShelter(undefined, "s-1", { needs_power: true, needs_pumping: false });
    expect(result.success).toBe(true);
  });

  it("updates other shelter description", async () => {
    makeShelterMock("other");
    const result = await updateShelter(undefined, "s-1", { shelter_description: "a yurt" });
    expect(result.success).toBe(true);
  });

  it("returns ValidationError when no fields to update", async () => {
    makeShelterMock("tent");
    const result = await updateShelter(undefined, "s-1", {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No fields to update");
  });

  it("returns error when db update fails", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "s-1", owner_user_id: "user-123", shelter_type: "tent" },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: { message: "Update error" } });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      return {};
    });

    const result = await updateShelter(undefined, "s-1", { name: "New Name" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update error");
  });

  it("updates RV length without recalculating fees when no amperage change", async () => {
    makeShelterMock("rv");
    const result = await updateShelter(undefined, "s-1", { rv_length_ft: 35 });
    expect(result.success).toBe(true);
    expect(calculateMemberFees).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: createShelter with RV/dimension fields provided (branches 3,4,5 left side)
// ---------------------------------------------------------------------------

describe("createShelter — RV and dimension field branches", () => {
  beforeEach(() => vi.clearAllMocks());

  function makeFullMock() {
    const mockShelterMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsertSingle = vi.fn().mockResolvedValue({ data: { id: "shelter-rv-1" }, error: null });
    const mockAssignInsert = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: { name: "Test User" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn(() => ({ maybeSingle: mockShelterMaybeSingle })),
                })),
              })),
            })),
          })),
          insert: vi.fn(() => ({ select: vi.fn(() => ({ single: mockInsertSingle })) })),
        };
      }
      if (table === "shelter_assignments") return { insert: mockAssignInsert };
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });
  }

  // Covers branch 3 side 0 (rv_length_ft provided → parseInt path), branch 4 side 0 (rv_amperage provided)
  it("creates RV shelter with rv_length_ft and rv_amperage provided", async () => {
    makeFullMock();
    const fd = makeShelterFormData({ shelter_type: "rv", name: "My RV" });
    fd.set("rv_length_ft", "35");
    fd.set("rv_amperage", "30");
    const result = await createShelter(undefined, fd);
    expect(result.success).toBe(true);
  });

  // Covers branch 5 side 0 (shelter_length_ft provided → parseFloat path)
  it("creates dimensioned shelter with shelter_length_ft, shelter_width_ft, shelter_height_ft provided", async () => {
    makeFullMock();
    const fd = makeShelterFormData({ shelter_type: "shiftpod", name: "My ShiftPod" });
    fd.set("shelter_length_ft", "10.5");
    fd.set("shelter_width_ft", "8.0");
    fd.set("shelter_height_ft", "7.5");
    const result = await createShelter(undefined, fd);
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: inviteToShelter — count=0 and max_occupants=null branches
// ---------------------------------------------------------------------------

describe("inviteToShelter — capacity null/zero branches", () => {
  beforeEach(() => vi.clearAllMocks());

  function makeInviteMock(shelterData: Record<string, unknown>) {
    const mockShelterSingle = vi.fn().mockResolvedValue({ data: shelterData });
    const mockExistingSingle = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })) };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockExistingSingle })) })) })),
          insert: mockInsert,
        };
      }
      return {};
    });
  }

  // Covers branch 24 side 1: shelter.shelter_assignments?.[0]?.count || 0 (count=0 → || fires)
  // Covers branch 26 side 1: shelter.max_occupants ?? 1 (max_occupants=null → ?? fires → 1)
  it("invites successfully when count is 0 and max_occupants is null (defaults to 1, 0 < 1 → not at capacity)", async () => {
    makeInviteMock({
      id: "shelter-1",
      owner_user_id: "user-123",
      max_occupants: null, // ?? 1 fires (branch 26 side 1)
      shelter_assignments: [{ count: 0 }], // || 0 fires (branch 24 side 1), 0 < 1 so not at capacity
    });
    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");
    expect(result.success).toBe(true);
  });

  // Also covers branch 24 side 1 when shelter_assignments array is empty
  it("invites successfully when shelter_assignments is empty array (count?.[0] is undefined → || 0)", async () => {
    makeInviteMock({
      id: "shelter-1",
      owner_user_id: "user-123",
      max_occupants: 4,
      shelter_assignments: [], // ?.[0] is undefined → || 0 fires (branch 24 side 1)
    });
    const result = await inviteToShelter(undefined, "shelter-1", "invitee-1");
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: deleteShelter — profile?.name null and shelter.name null right-sides
// ---------------------------------------------------------------------------

describe("deleteShelter — null name branches", () => {
  beforeEach(() => vi.clearAllMocks());

  function makeDeleteMock(shelterData: Record<string, unknown>, profileData: Record<string, unknown> | null) {
    const mockShelterSingle = vi.fn().mockResolvedValue({ data: shelterData });
    const mockDeleteEq = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: profileData, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
          delete: vi.fn(() => ({ eq: mockDeleteEq })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });
  }

  // Covers branch 61 side 1: profile?.name || "A member" — profile is null → "A member" used
  it("uses 'A member' when getProfileById returns null profile (branch 61 right side)", async () => {
    makeDeleteMock(
      { id: "shelter-1", owner_user_id: "user-123", shelter_type: "tent", name: "My Tent", rv_amperage: null },
      null, // null profile → profile?.name is undefined → "A member" fallback
    );
    const result = await deleteShelter(undefined, "shelter-1");
    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  // Covers branch 62 side 1: shelter.name || "Unnamed" — shelter.name is null → "Unnamed" used
  it("uses 'Unnamed' in change details when shelter.name is null (branch 62 right side)", async () => {
    makeDeleteMock(
      { id: "shelter-1", owner_user_id: "user-123", shelter_type: "tent", name: null, rv_amperage: null },
      { name: "Test User" },
    );
    const result = await deleteShelter(undefined, "shelter-1");
    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("Unnamed")]),
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: updateShelter — profile?.name null (branch 56 right side)
// ---------------------------------------------------------------------------

describe("updateShelter — null profile name branch", () => {
  beforeEach(() => vi.clearAllMocks());

  // Covers branch 56 side 1: profile?.name || "A member" right side in updateShelter
  it("uses 'A member' when profile has no name after update", async () => {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "s-1", owner_user_id: "user-123", shelter_type: "tent" },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: { name: null }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });

    const result = await updateShelter(undefined, "s-1", { name: "New Name" });
    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: updateShelter — uncovered arm-1 branches
// ---------------------------------------------------------------------------

describe("updateShelter — arm-1 branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  function makeShelterMock(shelterType: string) {
    const mockShelterSingle = vi.fn().mockResolvedValue({
      data: { id: "s-1", owner_user_id: "user-123", shelter_type: shelterType },
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }));
    const mockProfileSingle = vi.fn().mockResolvedValue({ data: { name: "User" }, error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockShelterSingle })) })),
          update: mockUpdate,
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockProfileSingle })) })) };
      }
      return {};
    });

    return { mockUpdate };
  }

  it("skips rv_length_ft update when not provided (B41 arm1)", async () => {
    makeShelterMock("rv");
    // rv_length_ft is absent → B41 arm1: if (data.rv_length_ft !== undefined) FALSE
    const result = await updateShelter(undefined, "s-1", { name: "Updated RV" });
    expect(result.success).toBe(true);
  });

  it("skips needs_power update when not provided on car shelter (B49 arm1)", async () => {
    makeShelterMock("car");
    // needs_power is absent → B49 arm1: if (data.needs_power !== undefined) FALSE
    const result = await updateShelter(undefined, "s-1", { needs_pumping: false });
    expect(result.success).toBe(true);
  });

  it("skips needs_pumping update when not provided on car shelter (B50 arm1)", async () => {
    makeShelterMock("car");
    // needs_pumping is absent → B50 arm1: if (data.needs_pumping !== undefined) FALSE
    const result = await updateShelter(undefined, "s-1", { needs_power: true });
    expect(result.success).toBe(true);
  });

  it("sets shelter_description to null when explicitly null on other shelter (B53 arm1)", async () => {
    const { mockUpdate } = makeShelterMock("other");
    // shelter_description !== undefined (null is not undefined), so the if block enters
    // data.shelter_description ?? null → null ?? null = null → B53 arm1 fires
    const result = await updateShelter(undefined, "s-1", { shelter_description: null });
    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ shelter_description: null }));
  });
});

// ---------------------------------------------------------------------------
// listShelterInviteCandidates
// ---------------------------------------------------------------------------
describe("listShelterInviteCandidates", () => {
  // Deliberately not the current year. The action must read the camp year off
  // the shelter row, so a fixture that tracked the clock would agree with a
  // wall-clock implementation and hide the regression.
  const SHELTER_CAMP_YEAR = new Date().getFullYear() - 2;

  interface CandidateMockOptions {
    shelter?: { id: string; owner_user_id: string; year: number } | null;
    shelterError?: { message: string } | null;
    attending?: Array<{ user_id: string }>;
    attendingError?: { message: string } | null;
    assigned?: Array<{ user_id: string }>;
    assignedError?: { message: string } | null;
    profiles?: Array<Record<string, unknown>>;
    profilesError?: { message: string } | null;
  }

  function mockCandidateQueries(options: CandidateMockOptions = {}) {
    const {
      shelter = { id: "s-1", owner_user_id: "user-123", year: SHELTER_CAMP_YEAR },
      shelterError = null,
      attending = [{ user_id: "member-1" }],
      attendingError = null,
      assigned = [{ user_id: "user-123" }],
      assignedError = null,
      profiles = [
        {
          id: "member-1",
          first_name: "Nick",
          last_name: "Parker",
          name: "Nick Parker",
          email: "member@example.com",
          profile_photo_path: null,
        },
      ],
      profilesError = null,
    } = options;

    const profilesIn = vi.fn();
    const attendingSecondEq = vi.fn().mockResolvedValue({ data: attending, error: attendingError });
    const attendingFirstEq = vi.fn(() => ({ eq: attendingSecondEq }));

    mockFrom.mockImplementation((table: string) => {
      if (table === "shelters") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: shelter, error: shelterError }),
            })),
          })),
        };
      }
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({ eq: attendingFirstEq })),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ data: assigned, error: assignedError }),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: profilesIn.mockReturnValue({
              in: vi.fn(() => ({
                neq: vi.fn(() => ({
                  order: vi.fn(() => ({
                    order: vi.fn().mockResolvedValue({ data: profiles, error: profilesError }),
                  })),
                })),
              })),
            }),
          })),
        };
      }
      return {};
    });

    return { profilesIn, attendingFirstEq, attendingSecondEq };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns attending members as invite candidates", async () => {
    mockCandidateQueries();

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual([
      {
        id: "member-1",
        firstName: "Nick",
        lastName: "Parker",
        displayName: "Nick P.",
        email: "member@example.com",
        photoUrl: null,
        gravatarUrl: expect.stringContaining("https://www.gravatar.com/avatar/"),
      },
    ]);
  });

  it("only asks for members who answered attending", async () => {
    const { attendingSecondEq } = mockCandidateQueries();

    await listShelterInviteCandidates(undefined, "s-1");

    expect(attendingSecondEq).toHaveBeenCalledWith("attendance_response", "attending");
  });

  it("scopes attendees to the shelter's camp year, not the current one", async () => {
    const { attendingFirstEq } = mockCandidateQueries();

    await listShelterInviteCandidates(undefined, "s-1");

    expect(attendingFirstEq).toHaveBeenCalledWith("year", SHELTER_CAMP_YEAR);
    expect(attendingFirstEq).not.toHaveBeenCalledWith("year", new Date().getFullYear());
  });

  it("excludes the owner and anyone already assigned or invited to the shelter", async () => {
    const { profilesIn } = mockCandidateQueries({
      attending: [{ user_id: "user-123" }, { user_id: "already-in" }, { user_id: "member-1" }],
      assigned: [{ user_id: "user-123" }, { user_id: "already-in" }],
    });

    await listShelterInviteCandidates(undefined, "s-1");

    expect(profilesIn).toHaveBeenCalledWith("id", ["member-1"]);
  });

  it("returns an empty list when nobody is attending", async () => {
    mockCandidateQueries({ attending: [] });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: true, data: [] });
  });

  it("returns an empty list when every attendee is already in the shelter", async () => {
    mockCandidateQueries({
      attending: [{ user_id: "already-in" }],
      assigned: [{ user_id: "already-in" }],
    });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: true, data: [] });
  });

  it("falls back to the generated name when first/last are blank", async () => {
    mockCandidateQueries({
      profiles: [
        {
          id: "member-1",
          first_name: "",
          last_name: "",
          name: "Cheddar Waffle",
          email: "cheddar@example.com",
          profile_photo_path: "https://example.com/photo.webp",
        },
      ],
    });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result.success && result.data[0]).toMatchObject({
      displayName: "Cheddar W.",
      photoUrl: "https://example.com/photo.webp",
    });
  });

  it("rejects callers who do not own the shelter", async () => {
    mockCandidateQueries({ shelter: { id: "s-1", owner_user_id: "someone-else", year: SHELTER_CAMP_YEAR } });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "Only the shelter owner can send invitations" });
  });

  it("reports a missing shelter", async () => {
    mockCandidateQueries({ shelter: null });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "Shelter not found" });
  });

  it("surfaces a shelter lookup failure", async () => {
    mockCandidateQueries({ shelter: null, shelterError: { message: "db down" } });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "db down" });
  });

  it("surfaces an attendance lookup failure", async () => {
    mockCandidateQueries({ attending: [], attendingError: { message: "camp years unavailable" } });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "camp years unavailable" });
  });

  it("surfaces an assignment lookup failure", async () => {
    mockCandidateQueries({ assigned: [], assignedError: { message: "assignments unavailable" } });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "assignments unavailable" });
  });

  it("surfaces a profile lookup failure", async () => {
    mockCandidateQueries({ profiles: [], profilesError: { message: "profiles unavailable" } });

    const result = await listShelterInviteCandidates(undefined, "s-1");

    expect(result).toEqual({ success: false, error: "profiles unavailable" });
  });
});
