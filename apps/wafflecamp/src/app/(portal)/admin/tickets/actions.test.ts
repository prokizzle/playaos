import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/cache", () => ({
  invalidate: { adminTickets: vi.fn() },
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

const mockUpsertCampYear = vi.fn();
vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({})),
}));

import { AuthError, ValidationError } from "@/lib/errors/errors";

import { updateTicketStatus, updateVehiclePassStatus } from "./actions";

describe("tickets admin actions", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockReset();
    vi.mocked(requireAuth).mockResolvedValue({ id: "admin" } as never);
    mockRequireAdminProfile.mockReset();
    mockRequireAdminProfile.mockResolvedValue(undefined);
    mockUpsertCampYear.mockReset();
    mockUpsertCampYear.mockResolvedValue({ error: null });
  });

  it("does not call requireAdminProfile or upsertCampYear when requireAuth throws", async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new AuthError());

    const fd = new FormData();
    fd.set("userId", "user-1");
    fd.set("status", "have_ticket");
    fd.set("confirmationNumber", "");

    await expect(updateTicketStatus(fd)).rejects.toBeInstanceOf(AuthError);
    expect(mockRequireAdminProfile).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("does not invalidate when upsertCampYear returns an error", async () => {
    const { invalidate } = await import("@/lib/cache");
    mockUpsertCampYear.mockResolvedValue({ error: { message: "fail" } });

    const fd = new FormData();
    fd.set("userId", "user-1");
    fd.set("status", "have_ticket");
    fd.set("confirmationNumber", "");

    await expect(updateTicketStatus(fd)).rejects.toThrow(/Failed to update ticket status/);
    expect(invalidate.adminTickets).not.toHaveBeenCalled();
  });

  it("invalidates tickets cache when upsert succeeds", async () => {
    const { invalidate } = await import("@/lib/cache");

    const fd = new FormData();
    fd.set("userId", "user-1");
    fd.set("status", "have_ticket");
    fd.set("confirmationNumber", "");

    await updateTicketStatus(fd);
    expect(invalidate.adminTickets).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin");
  });

  it("throws ValidationError when userId is missing", async () => {
    const fd = new FormData();
    fd.set("status", "have_ticket");
    await expect(updateTicketStatus(fd)).rejects.toBeInstanceOf(ValidationError);
  });

  it("throws ValidationError when ticket status is invalid", async () => {
    const fd = new FormData();
    fd.set("userId", "user-1");
    fd.set("status", "not_a_real_status");
    fd.set("confirmationNumber", "");
    await expect(updateTicketStatus(fd)).rejects.toBeInstanceOf(ValidationError);
  });

  describe("updateVehiclePassStatus", () => {
    it("does not call requireAdminProfile or upsertCampYear when requireAuth throws", async () => {
      const { requireAuth } = await import("@/lib/errors/helpers");
      vi.mocked(requireAuth).mockRejectedValueOnce(new AuthError());

      const fd = new FormData();
      fd.set("userId", "user-1");
      fd.set("status", "have_pass");
      fd.set("confirmationNumber", "");

      await expect(updateVehiclePassStatus(fd)).rejects.toBeInstanceOf(AuthError);
      expect(mockRequireAdminProfile).not.toHaveBeenCalled();
      expect(mockUpsertCampYear).not.toHaveBeenCalled();
    });

    it("invalidates when upsert succeeds", async () => {
      const { invalidate } = await import("@/lib/cache");

      const fd = new FormData();
      fd.set("userId", "user-1");
      fd.set("status", "have_pass");
      fd.set("confirmationNumber", "ABC");

      await updateVehiclePassStatus(fd);
      expect(invalidate.adminTickets).toHaveBeenCalledOnce();
    });

    it("throws and does not invalidate when upsert fails", async () => {
      const { invalidate } = await import("@/lib/cache");
      mockUpsertCampYear.mockResolvedValue({ error: { message: "bad" } });

      const fd = new FormData();
      fd.set("userId", "user-1");
      fd.set("status", "need_pass");
      fd.set("confirmationNumber", "");

      await expect(updateVehiclePassStatus(fd)).rejects.toThrow(/Failed to update vehicle pass status/);
      expect(invalidate.adminTickets).not.toHaveBeenCalled();
    });

    it("throws ValidationError when vehicle pass status is invalid", async () => {
      const fd = new FormData();
      fd.set("userId", "user-1");
      fd.set("status", "invalid");
      fd.set("confirmationNumber", "");
      await expect(updateVehiclePassStatus(fd)).rejects.toBeInstanceOf(ValidationError);
    });
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { requireAdminProfile } = await import("@/lib/queries/profiles");
    const { createServiceClient } = await import("@/lib/supabase/server");
    const { buildTicketsDomain } = await import("@/lib/playaos/domains/tickets");
    const user = await requireAuth();
    await requireAdminProfile(createServiceClient(), user.id);
    return {
      tickets: buildTicketsDomain(() => {
        throw new Error("Unexpected API call");
      }, "legacy"),
      session: { getCurrentMember: async () => ({ id: user.id }) },
    };
  },
}));
