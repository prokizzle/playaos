import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";

// Set TOKEN_SECRET before any imports that may trigger the module
process.env.TOKEN_SECRET = "test-secret-for-actions-tests";

import { signShelterInviteToken } from "@/lib/tokens/shelter-invite";

const mockUpsert = vi.fn();

// Chainable builder for shelter_assignments update/delete queries
function makeShelterAssignmentsChain() {
  return {
    update: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockResolvedValue({ data: [{ id: "assignment-1" }], error: null }),
          }),
        }),
      }),
    }),
    delete: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  };
}

const shelterAssignmentsChain = makeShelterAssignmentsChain();
const memberCampYearsChain = {
  upsert: mockUpsert,
};

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === "shelter_assignments") {
        return shelterAssignmentsChain;
      }
      if (table === "member_camp_years") {
        return memberCampYearsChain;
      }
      return {};
    }),
  })),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}));

const SHELTER_ID = "shelter-test-123";
const REQUESTER_ID = "requester-test-456";

describe("confirmShelterRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsert.mockResolvedValue({ error: null });

    // Reset chains
    shelterAssignmentsChain.update = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockResolvedValue({ data: [{ id: "assignment-1" }], error: null }),
          }),
        }),
      }),
    });
    shelterAssignmentsChain.delete = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    });
  });

  it("valid token → updates assignment status to confirmed and marks wizard done", async () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);

    const { confirmShelterRequest } = await import("./actions");
    const result = await confirmShelterRequest(token);

    expect(result.success).toBe(true);
    expect(shelterAssignmentsChain.update).toHaveBeenCalledWith({ status: "confirmed" });
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: REQUESTER_ID, shelter_wizard_done: true }),
      { onConflict: "user_id,year" },
    );
  });

  it("returns error for invalid token", async () => {
    const { confirmShelterRequest } = await import("./actions");
    const result = await confirmShelterRequest("not-a-valid-token");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toMatch(/invalid or expired/i);
  });

  describe("expired token", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns failure for expired token (8 days later)", async () => {
      const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
      // Advance past the 7-day TTL
      vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);

      const { confirmShelterRequest } = await import("./actions");
      const result = await confirmShelterRequest(token);

      expect(result.success).toBe(false);
      assert(!result.success);
      expect(result.error).toMatch(/invalid or expired/i);
    });
  });

  describe("already processed token", () => {
    beforeEach(() => {
      // Mock update to return zero rows (assignment already processed/removed)
      shelterAssignmentsChain.update = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              select: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        }),
      });
    });

    it("returns success but does NOT call shelter_wizard_done upsert", async () => {
      const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);

      const { confirmShelterRequest } = await import("./actions");
      const result = await confirmShelterRequest(token);

      expect(result.success).toBe(true);
      expect(mockUpsert).not.toHaveBeenCalled();
    });
  });

  it("returns error when assignment update fails (DB error)", async () => {
    shelterAssignmentsChain.update = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockResolvedValue({ data: null, error: { message: "update failed" } }),
          }),
        }),
      }),
    });

    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    const { confirmShelterRequest } = await import("./actions");
    const result = await confirmShelterRequest(token);

    expect(result.success).toBe(false);
  });

  it("returns error when wizard upsert fails", async () => {
    mockUpsert.mockResolvedValue({ error: { message: "upsert failed" } });

    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    const { confirmShelterRequest } = await import("./actions");
    const result = await confirmShelterRequest(token);

    expect(result.success).toBe(false);
  });
});

describe("declineShelterRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    shelterAssignmentsChain.delete = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    });
  });

  it("valid token → deletes the assignment row", async () => {
    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);

    const { declineShelterRequest } = await import("./actions");
    const result = await declineShelterRequest(token);

    expect(result.success).toBe(true);
    expect(shelterAssignmentsChain.delete).toHaveBeenCalled();
  });

  it("returns error for invalid token", async () => {
    const { declineShelterRequest } = await import("./actions");
    const result = await declineShelterRequest("bad-token-value");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toMatch(/invalid or expired/i);
  });

  it("returns error when delete fails (DB error)", async () => {
    shelterAssignmentsChain.delete = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: { message: "delete failed" } }),
      }),
    });

    const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
    const { declineShelterRequest } = await import("./actions");
    const result = await declineShelterRequest(token);

    expect(result.success).toBe(false);
  });

  describe("expired token", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns error for expired token (8 days later)", async () => {
      const token = signShelterInviteToken(SHELTER_ID, REQUESTER_ID);
      vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);

      const { declineShelterRequest } = await import("./actions");
      const result = await declineShelterRequest(token);

      expect(result.success).toBe(false);
      assert(!result.success);
      expect(result.error).toMatch(/invalid or expired/i);
    });
  });
});
