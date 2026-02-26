import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockUpdate = vi.fn();
const mockUpdateEq = vi.fn();
const mockCampYearMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: mockCampYearMaybeSingle,
              })),
            })),
          })),
        };
      }
      // profiles table
      return {
        update: mockUpdate,
      };
    }),
  })),
}));

import { saveDuesTier } from "./actions";

describe("saveDuesTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockUpdateEq });
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it("saves tier when no transport restriction", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "personal_vehicle" } });

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("allows supporter tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("user-123", "supporter");

    expect(result).toEqual({ success: true });
  });

  it("allows patron tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("user-123", "patron");

    expect(result).toEqual({ success: true });
  });

  it("rejects base tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ error: "Your transport mode requires a minimum Supporter tier" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("rejects standard tier for private_plane", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "private_plane" } });

    const result = await saveDuesTier("user-123", "standard");

    expect(result).toEqual({ error: "Your transport mode requires a minimum Supporter tier" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("allows base tier when transport_mode is null", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: null } });

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ success: true });
  });
});
