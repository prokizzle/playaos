import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

vi.mock("@/lib/content", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/content")>();
  return {
    ...original,
    getDuesTierById: vi.fn(original.getDuesTierById),
    getMinimumTierForTransport: vi.fn(original.getMinimumTierForTransport),
    isTierAllowedForTransport: vi.fn(original.isTierAllowedForTransport),
  };
});

const mockUpdate = vi.fn();
const mockUpdateEq = vi.fn();
const mockCampYearMaybeSingle = vi.fn();

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "user-123" }),
}));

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

    const result = await saveDuesTier("base");

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("allows supporter tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("supporter");

    expect(result.success).toBe(true);
  });

  it("allows patron tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("patron");

    expect(result.success).toBe(true);
  });

  it("rejects base tier for burner_air", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("base");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Your transport mode requires a minimum Supporter tier");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("rejects standard tier for private_plane", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "private_plane" } });

    const result = await saveDuesTier("standard");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Your transport mode requires a minimum Supporter tier");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("allows base tier when transport_mode is null", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: null } });

    const result = await saveDuesTier("base");

    expect(result.success).toBe(true);
  });

  it("returns failure when profiles update fails (line 38 database error branch)", async () => {
    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "personal_vehicle" } });
    mockUpdateEq.mockResolvedValueOnce({ error: { message: "DB write failed" } });

    const result = await saveDuesTier("base");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to save tier selection");
  });

  it("uses minTierId as fallback name when getDuesTierById returns undefined", async () => {
    const { getDuesTierById, isTierAllowedForTransport } = await import("@/lib/content");
    vi.mocked(isTierAllowedForTransport).mockReturnValueOnce(false);
    vi.mocked(getDuesTierById).mockReturnValueOnce(undefined);

    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("base");

    expect(result.success).toBe(false);
    if (!result.success) {
      // minTierId is "supporter", getDuesTierById returned undefined, so it falls back to minTierId
      expect(result.error).toContain("supporter");
    }
  });

  it("uses 'required' when getMinimumTierForTransport returns null (line 31 false branch)", async () => {
    const { isTierAllowedForTransport, getMinimumTierForTransport } = await import("@/lib/content");
    vi.mocked(isTierAllowedForTransport).mockReturnValueOnce(false);
    vi.mocked(getMinimumTierForTransport).mockReturnValueOnce(null as unknown as string);

    mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "burner_air" } });

    const result = await saveDuesTier("base");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("required");
    }
  });

  describe("PLAYAOS_BACKEND gate", () => {
    afterEach(() => {
      backendFlag.backend = "legacy";
    });

    it("legacy: writes the tier to the legacy profile", async () => {
      mockCampYearMaybeSingle.mockResolvedValue({ data: { transport_mode: "personal_vehicle" } });

      const result = await saveDuesTier("base");

      expect(result.success).toBe(true);
      expect(mockUpdate).toHaveBeenCalledWith({ selected_dues_tier: "base" });
    });

    it("playaos: fails explicitly without touching the legacy database", async () => {
      backendFlag.backend = "playaos";
      const { createServiceClient } = await import("@/lib/supabase/server");

      const result = await saveDuesTier("base");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("Pay dues is not available on the PlayaOS backend");
      expect(createServiceClient).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });
  });
});
