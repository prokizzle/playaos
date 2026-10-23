import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHasProfileRole, mockRequireAuth, mockUpsert } = vi.hoisted(() => ({
  mockHasProfileRole: vi.fn(),
  mockRequireAuth: vi.fn(),
  mockUpsert: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminLogistics: vi.fn(),
    adminShelters: vi.fn(),
  },
}));

vi.mock("@/lib/errors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/errors")>();
  return {
    ...actual,
    requireAuth: mockRequireAuth,
  };
});

vi.mock("@/lib/queries", () => ({
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  hasProfileRole: mockHasProfileRole,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      upsert: mockUpsert,
    })),
  })),
}));

import { invalidate } from "@/lib/cache";

import { saveShelterSlotLimits } from "./actions";

describe("saveShelterSlotLimits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockHasProfileRole.mockResolvedValue(true);
    mockUpsert.mockResolvedValue({ error: null });
  });

  it("saves sanitized slot limits and revalidates logistics and shelters", async () => {
    const result = await saveShelterSlotLimits({ tent: 50, rv: 20, shiftpod: 12.8 });

    expect(result.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "shelter_slot_limits_by_type",
        value: '{"rv":20,"shiftpod":12,"tent":50}',
      }),
      { onConflict: "key" },
    );
    expect(invalidate.adminLogistics).toHaveBeenCalled();
    expect(invalidate.adminShelters).toHaveBeenCalled();
  });

  it("rejects non-admin users", async () => {
    mockHasProfileRole.mockResolvedValue(false);

    const result = await saveShelterSlotLimits({ tent: 50 });

    expect(result.success).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(invalidate.adminLogistics).not.toHaveBeenCalled();
    expect(invalidate.adminShelters).not.toHaveBeenCalled();
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => ({
    campSettings: (await import("@/lib/playaos/domains/camp-settings")).buildCampSettingsDomain(() => {
      throw new Error("Legacy test must not call API");
    }, "legacy"),
  }),
}));
