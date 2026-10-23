import { beforeEach, describe, expect, it, vi } from "vitest";

const { update, requireMember, legacyAuth, track, invalidate } = vi.hoisted(() => ({
  update: vi.fn(),
  requireMember: vi.fn(),
  legacyAuth: vi.fn(),
  track: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: requireMember }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: legacyAuth }));
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error };
    }
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    throw new Error("Legacy database touched");
  }),
  createServiceClient: vi.fn(),
}));
vi.mock("@/lib/analytics", () => ({ track, EVENTS: { COMMUNICATION_PREFERENCES_UPDATED: "preferences" } }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: invalidate } }));

import { updateAdminNotificationPreferences, updateCommunicationPreferences } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireMember.mockResolvedValue({ member: { id: "api-member" }, domains: { preferences: { update } } });
});
describe("profile preference cutover", () => {
  it("updates marketing through authenticated member facade", async () => {
    expect((await updateCommunicationPreferences(true)).success).toBe(true);
    expect(update).toHaveBeenCalledWith("api-member", { emailMarketingOptIn: true });
    expect(legacyAuth).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("api-member", "preferences", { emailMarketingOptIn: true });
  });
  it("updates admin flags without rewriting marketing consent", async () => {
    const prefs = { applications: true, payments: true, shifts: false, logistics: false, shiftCoverageAlerts: true };
    expect((await updateAdminNotificationPreferences(prefs)).success).toBe(true);
    expect(update).toHaveBeenCalledWith("api-member", { adminNotifications: prefs });
    expect(legacyAuth).not.toHaveBeenCalled();
  });
  it("does not invalidate after forbidden write", async () => {
    update.mockRejectedValueOnce(new Error("Forbidden"));
    expect((await updateCommunicationPreferences(false)).success).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
