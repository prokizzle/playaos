import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Shared mock functions
const mockInsert = vi.fn();
const mockDelete = vi.fn();
const mockUpdate = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockSingle = vi.fn();

// Create chainable mock for Supabase
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.from = vi.fn(() => chain);
  chain.select = mockSelect;
  chain.insert = mockInsert;
  chain.update = vi.fn(() => ({
    eq: mockUpdate,
  }));
  chain.delete = vi.fn(() => ({
    eq: mockDelete,
  }));
  chain.eq = mockEq;
  chain.single = mockSingle;

  return chain;
}

/** Re-establish chain connections after clearAllMocks */
function setupChainMocks() {
  const chain = createChainableMock();
  mockSelect.mockReturnValue(chain);
  mockEq.mockReturnValue(chain);
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    const chain = setupChainMocks();
    return Promise.resolve(chain);
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminShelters: vi.fn() },
}));

vi.mock("@/lib/contracts/shelters", () => ({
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

import { identifyFromDb } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidShelterUpdate } from "@/lib/contracts/shelters";

import { adminAssignToShelter, adminDeleteShelter, approveShelterAssignment, updateShelter } from "./actions";

describe("approveShelterAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates assignment status to confirmed and invalidates cache", async () => {
    const result = await approveShelterAssignment("assignment-1");

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith("id", "assignment-1");
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValueOnce({
      error: { message: "Approve failed" },
    });

    const result = await approveShelterAssignment("assignment-1");

    expect(result).toEqual({ error: "Approve failed" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

describe("adminAssignToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("assigns member to shelter when not already assigned", async () => {
    // First query: check existing - returns null (no existing)
    mockSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ success: true });
    expect(mockInsert).toHaveBeenCalledWith({
      shelter_id: "shelter-1",
      user_id: "user-1",
      is_owner: false,
      status: "confirmed",
    });
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("user-1");
  });

  it("returns error when member is already assigned", async () => {
    // First query: check existing - returns an existing assignment
    mockSingle.mockResolvedValueOnce({
      data: { id: "existing-assignment" },
      error: null,
    });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({
      error: "Member is already assigned to this shelter",
    });
    expect(mockInsert).not.toHaveBeenCalled();
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: null });
    mockInsert.mockResolvedValueOnce({
      error: { message: "Insert failed" },
    });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result).toEqual({ error: "Insert failed" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

describe("updateShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates shelter with validated data for RV type", async () => {
    // First query: get shelter type
    mockSingle
      .mockResolvedValueOnce({
        data: { shelter_type: "rv" },
        error: null,
      })
      // Second query after update: get owner_user_id
      .mockResolvedValueOnce({
        data: { owner_user_id: "owner-1" },
        error: null,
      });

    const data = {
      name: "My RV",
      max_occupants: 2,
      rv_length_ft: 30,
      rv_amperage: 30,
    };

    const result = await updateShelter("shelter-1", data);

    expect(result).toEqual({ success: true });
    expect(assertValidShelterUpdate).toHaveBeenCalledWith("rv", data);
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("owner-1");
  });

  it("returns error when shelter not found", async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result).toEqual({ error: "Shelter not found" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("returns error when validation fails", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { shelter_type: "rv" },
      error: null,
    });

    (assertValidShelterUpdate as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error("RV length is required");
    });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result).toEqual({ error: "RV length is required" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("returns error when DB update fails", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { shelter_type: "tent" },
      error: null,
    });
    mockUpdate.mockResolvedValueOnce({
      error: { message: "DB error" },
    });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result).toEqual({ error: "DB error" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

describe("adminDeleteShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes shelter and invalidates cache", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "shelter-1",
                    owner_user_id: "owner-1",
                    shelter_type: "tent",
                  },
                  error: null,
                }),
              })),
            })),
            delete: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ error: null }),
            })),
          };
        }
        return {};
      }),
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result).toEqual({ success: true });
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("returns error when shelter not found", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: null,
              error: null,
            }),
          })),
        })),
      })),
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result).toEqual({ error: "Shelter not found" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });

  it("cleans up RV fee assignments before deleting", async () => {
    const feeDeleteEq3 = vi.fn().mockResolvedValue({ error: null });
    const feeDeleteEq2 = vi.fn(() => ({ eq: feeDeleteEq3 }));
    const feeDeleteEq1 = vi.fn(() => ({ eq: feeDeleteEq2 }));

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "shelter-1",
                    owner_user_id: "owner-1",
                    shelter_type: "rv",
                  },
                  error: null,
                }),
              })),
            })),
            delete: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ error: null }),
            })),
          };
        }
        if (table === "fee_assignments") {
          return {
            delete: vi.fn(() => ({
              eq: feeDeleteEq1,
            })),
          };
        }
        return {};
      }),
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result).toEqual({ success: true });
    expect(feeDeleteEq1).toHaveBeenCalledWith("user_id", "owner-1");
    expect(feeDeleteEq2).toHaveBeenCalledWith("fee_type", "addon");
    expect(feeDeleteEq3).toHaveBeenCalledWith("year", new Date().getFullYear());
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("returns error when delete fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "shelter-1",
                    owner_user_id: null,
                    shelter_type: "tent",
                  },
                  error: null,
                }),
              })),
            })),
            delete: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                error: { message: "Delete failed" },
              }),
            })),
          };
        }
        return {};
      }),
    });

    const result = await adminDeleteShelter("shelter-1");

    expect(result).toEqual({ error: "Delete failed" });
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});
