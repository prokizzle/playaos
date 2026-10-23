import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockInsert = vi.fn();
const mockDelete = vi.fn();
const mockUpdateEq = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockIn = vi.fn();
const mockSingle = vi.fn();
const mockMaybeSingle = vi.fn();
const mockOrder = vi.fn();
const mockLimit = vi.fn();

function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.from = vi.fn(() => chain);
  chain.select = mockSelect;
  chain.insert = mockInsert;
  chain.update = vi.fn(() => ({
    eq: mockUpdateEq,
  }));
  chain.delete = vi.fn(() => ({
    eq: mockDelete,
  }));
  chain.eq = mockEq;
  chain.in = mockIn;
  chain.single = mockSingle;
  chain.maybeSingle = mockMaybeSingle;
  chain.order = mockOrder;
  chain.limit = mockLimit;

  return chain;
}

function resetQueryMocks() {
  mockInsert.mockReset();
  mockDelete.mockReset();
  mockUpdateEq.mockReset();
  mockSelect.mockReset();
  mockEq.mockReset();
  mockIn.mockReset();
  mockSingle.mockReset();
  mockMaybeSingle.mockReset();
  mockOrder.mockReset();
  mockLimit.mockReset();
}

function wireChainMocks() {
  const chain = createChainableMock();
  mockSelect.mockReturnValue(chain);
  mockEq.mockReturnValue(chain);
  mockIn.mockResolvedValue({ count: 0, error: null });
  mockOrder.mockReturnValue(chain);
  mockLimit.mockReturnValue(chain);
  mockInsert.mockReturnValue(chain);
  return chain;
}

function setupChainMocks() {
  resetQueryMocks();
  return wireChainMocks();
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => wireChainMocks()),
  createClient: vi.fn(() => Promise.resolve(wireChainMocks())),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminShelters: vi.fn(), memberShelter: vi.fn() },
}));

vi.mock("@/lib/contracts/shelters", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts/shelters")>();
  return {
    ...actual,
    assertValidShelterUpdate: vi.fn(),
    assertValidShelterData: vi.fn(),
    normalizeShelterUpdateForValidation: vi.fn((_type: string, _current: unknown, data: unknown) => data),
    isRvType: vi.fn((type: string) => ["rv", "trailer", "fifth_wheel"].includes(type)),
    isDimensionedType: vi.fn((type: string) => ["shiftpod", "tent", "hexayurt", "car", "truck", "van"].includes(type)),
  };
});

vi.mock("@/lib/errors/helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/errors/helpers")>();
  return {
    ...actual,
    requireAuth: vi.fn().mockResolvedValue({ id: "admin-1" }),
  };
});

vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: vi.fn().mockResolvedValue({ id: "admin-1", role: "admin" }),
}));

vi.mock("@/lib/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn().mockResolvedValue({
    feeTierId: "tier-1",
    finalAmount: 100,
    discountCodeId: null,
  }),
  updateMemberFees: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    SHELTER_ASSIGNMENT_REMOVED: "Shelter Assignment Removed",
    SHELTER_ASSIGNMENT_APPROVED: "Shelter Assignment Approved",
    MEMBER_ASSIGNED_TO_SHELTER: "Member Assigned to Shelter",
    SHELTER_CREATED: "Shelter Created",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

import { identifyFromDb } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidShelterUpdate } from "@/lib/contracts/shelters";
import { requireAuth } from "@/lib/errors/helpers";
import { requireAdminProfile } from "@/lib/queries/profiles";

import {
  adminAssignToShelter,
  adminCreateShelterForMember,
  adminDeleteShelter,
  adminMoveAssignment,
  adminSetAssignmentStatus,
  adminTransferOwnership,
  approveShelterAssignment,
  clearShelterPlacement,
  removeShelterAssignment,
  updateShelter,
  updateShelterPlacement,
} from "./actions";

describe("admin shelter auth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
  });

  it("denies approveShelterAssignment when caller is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));
    const result = await approveShelterAssignment("assignment-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Admin access required");
  });
});

describe("approveShelterAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it("updates assignment status to confirmed and invalidates cache", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "assignment-1", status: "pending", user_id: "user-1" },
      error: null,
    });

    const result = await approveShelterAssignment("assignment-1");

    expect(result.success).toBe(true);
    expect(mockUpdateEq).toHaveBeenCalledWith("id", "assignment-1");
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("no-ops when already confirmed", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "assignment-1", status: "confirmed", user_id: "user-1" },
      error: null,
    });

    const result = await approveShelterAssignment("assignment-1");
    expect(result.success).toBe(true);
    expect(mockUpdateEq).not.toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "assignment-1", status: "pending", user_id: "user-1" },
      error: null,
    });
    mockUpdateEq.mockResolvedValueOnce({ error: { message: "Approve failed" } });

    const result = await approveShelterAssignment("assignment-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Approve failed");
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

describe("removeShelterAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockSingle.mockResolvedValue({ data: { user_id: "user-42" }, error: null });
    mockDelete.mockResolvedValue({ error: null });
  });

  it("deletes assignment and emits analytics sync", async () => {
    const result = await removeShelterAssignment("assignment-42");
    expect(result.success).toBe(true);
    expect(mockDelete).toHaveBeenCalledWith("id", "assignment-42");
    expect(identifyFromDb).toHaveBeenCalledWith("user-42");
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });
});

describe("placement actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it("updateShelterPlacement writes map coordinates", async () => {
    const result = await updateShelterPlacement("shelter-1", 12, 34);
    expect(result.success).toBe(true);
    expect(mockUpdateEq).toHaveBeenCalledWith("id", "shelter-1");
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("clearShelterPlacement nulls map coordinates", async () => {
    const result = await clearShelterPlacement("shelter-1");
    expect(result.success).toBe(true);
    expect(mockUpdateEq).toHaveBeenCalledWith("id", "shelter-1");
  });
});

describe("adminAssignToShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockInsert.mockResolvedValue({ error: null });
  });

  it("assigns member to shelter when not already assigned", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "shelter-1",
        max_occupants: 4,
        year: 2026,
        shelter_type: "tent",
      },
      error: null,
    });
    mockIn.mockResolvedValueOnce({ count: 1, error: null });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result.success).toBe(true);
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
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: "existing-assignment" }, error: null });

    const result = await adminAssignToShelter("shelter-1", "user-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member is already assigned to this shelter");
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns capacity error unless forceOverCapacity", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "shelter-1",
        max_occupants: 1,
        year: 2026,
        shelter_type: "tent",
      },
      error: null,
    });
    mockIn.mockResolvedValueOnce({ count: 1, error: null });

    const blocked = await adminAssignToShelter("shelter-1", "user-1");
    expect(blocked.success).toBe(false);
    if (!blocked.success) expect(blocked.error).toContain("at capacity");

    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "shelter-1",
        max_occupants: 1,
        year: 2026,
        shelter_type: "tent",
      },
      error: null,
    });
    mockIn.mockResolvedValueOnce({ count: 1, error: null });
    mockInsert.mockResolvedValueOnce({ error: null });

    const forced = await adminAssignToShelter("shelter-1", "user-1", { forceOverCapacity: true });
    expect(forced.success).toBe(true);
  });
});

describe("adminMoveAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockInsert.mockResolvedValue({ error: null });
    mockDelete.mockResolvedValue({ error: null });
  });

  it("moves a non-owner into the target shelter", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    const client = {
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi
                  .fn()
                  .mockResolvedValueOnce({ data: { id: "shelter-2", year: 2026 }, error: null })
                  .mockResolvedValueOnce({
                    data: {
                      id: "shelter-2",
                      max_occupants: 4,
                      year: 2026,
                      shelter_type: "tent",
                    },
                    error: null,
                  }),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          let call = 0;
          return {
            select: vi.fn((cols?: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) {
                return {
                  eq: vi.fn(() => ({
                    in: vi.fn().mockResolvedValue({ count: 0, error: null }),
                  })),
                };
              }
              return {
                eq: vi.fn(() => ({
                  eq: vi.fn(() => {
                    call += 1;
                    if (call === 1) {
                      return { maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
                    }
                    return Promise.resolve({
                      data: [{ id: "old-a", is_owner: false, shelter_id: "shelter-1" }],
                      error: null,
                    });
                  }),
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                })),
              };
            }),
            delete: vi.fn(() => ({
              in: vi.fn().mockResolvedValue({ error: null }),
              eq: vi.fn().mockResolvedValue({ error: null }),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { id: "new-a" }, error: null }),
              })),
            })),
          };
        }
        return {};
      }),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(client as never);

    const result = await adminMoveAssignment("user-1", "shelter-2");
    expect(result.success).toBe(true);
  });
});

describe("adminSetAssignmentStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it("confirms an invited assignment", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "a1", status: "invited", user_id: "user-1" },
      error: null,
    });
    const result = await adminSetAssignmentStatus("a1", "confirmed");
    expect(result.success).toBe(true);
  });

  it("rejects status changes on confirmed assignments", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "a1", status: "confirmed", user_id: "user-1" },
      error: null,
    });
    const result = await adminSetAssignmentStatus("a1", "declined");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Confirmed assignments");
  });
});

describe("adminTransferOwnership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
  });

  it("promotes an existing assignee to owner", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    const client = {
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "s1",
                    owner_user_id: "old-owner",
                    shelter_type: "tent",
                    rv_amperage: null,
                    year: 2026,
                  },
                  error: null,
                }),
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ error: null }),
            })),
          };
        }
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: "asg-1", is_owner: false, status: "confirmed" },
                    error: null,
                  }),
                })),
              })),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn().mockResolvedValue({ error: null }),
              })),
            })),
          };
        }
        return {};
      }),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(client as never);

    const result = await adminTransferOwnership("s1", "new-owner");
    expect(result.success).toBe(true);
  });
});

describe("adminCreateShelterForMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
  });

  it("creates shelter and owner assignment", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    const client = {
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn(() => ({
                      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                    })),
                  })),
                })),
              })),
            })),
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: "new-shelter", shelter_type: "tent" },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
          };
        }
        return {};
      }),
    };
    vi.mocked(createServiceClient).mockReturnValueOnce(client as never);

    const result = await adminCreateShelterForMember("user-1", {
      shelter_type: "tent",
      name: "Camp Tent",
      max_occupants: 2,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.shelterId).toBe("new-shelter");
  });
});

describe("updateShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it("updates shelter with validated data for RV type", async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        shelter_type: "rv",
        shelter_length_ft: null,
        shelter_width_ft: null,
        shelter_height_ft: null,
        shelter_description: null,
        owner_user_id: "owner-1",
        rv_amperage: 30,
      },
      error: null,
    });

    const data = {
      name: "My RV",
      max_occupants: 2,
      rv_length_ft: 30,
      rv_amperage: 30,
    };

    const result = await updateShelter("shelter-1", data);

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.feesRecalculated).toBe(false);
    expect(assertValidShelterUpdate).toHaveBeenCalledWith("rv", data);
    expect(invalidate.adminShelters).toHaveBeenCalled();
    expect(identifyFromDb).toHaveBeenCalledWith("owner-1");
  });

  it("returns error when shelter not found", async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await updateShelter("shelter-1", { name: "Test" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shelter not found");
  });
});

describe("adminDeleteShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupChainMocks();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    vi.mocked(requireAdminProfile).mockResolvedValue({ id: "admin-1", role: "admin" } as never);
    mockDelete.mockResolvedValue({ error: null });
  });

  it("deletes shelter after loading it", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "shelter-1", owner_user_id: "owner-1", shelter_type: "tent" },
      error: null,
    });

    const result = await adminDeleteShelter("shelter-1");
    expect(result.success).toBe(true);
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { buildAdminShelterOperations } = await import("@/lib/playaos/domains/shelters-admin");
    return {
      shelters: buildAdminShelterOperations(() => {
        throw new Error("Unexpected API call");
      }, "legacy"),
    };
  },
}));
