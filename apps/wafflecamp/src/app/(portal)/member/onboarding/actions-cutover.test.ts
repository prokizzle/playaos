import { beforeEach, describe, expect, it, vi } from "vitest";

const { createShelter, updateState, requireMember, legacyAuth, updateUser, invalidate } = vi.hoisted(() => ({
  createShelter: vi.fn(),
  updateState: vi.fn(),
  requireMember: vi.fn(),
  legacyAuth: vi.fn(),
  updateUser: vi.fn(),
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
  createClient: () => ({ auth: { updateUser } }),
  createServiceClient: vi.fn(),
}));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: invalidate } }));
vi.mock("@/lib/email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import {
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateRequiredFields,
} from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  updateState.mockReset();
  requireMember.mockResolvedValue({
    member: { id: "api-member" },
    domains: {
      onboarding: { updateState },
      memberPortal: { getOnboarding: async () => ({ year: 2027 }) },
      shelters: { createWizardShelter: createShelter },
    },
  });
  legacyAuth.mockResolvedValue({ id: "auth-user" });
  updateUser.mockResolvedValue({ error: null });
});
describe("onboarding completion cutover", () => {
  it("preserves profile field mapping and selected transport mode", async () => {
    await updateRequiredFields({
      first_name: "A",
      last_name: "B",
      phone: "123",
      emergency_contact_name: "C",
      emergency_contact_phone: "456",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
      transport_mode: "burner_air",
    });
    expect(updateState).toHaveBeenCalledWith("api-member", {
      firstName: "A",
      lastName: "B",
      phone: "123",
      emergencyContactName: "C",
      emergencyContactPhone: "456",
      dietaryRestrictions: ["vegan"],
      tshirtSize: "M",
      transportMode: "burner_air",
    });
    expect(legacyAuth).not.toHaveBeenCalled();
  });
  it("writes completion flags and attendance through facade", async () => {
    await skipPasswordGate();
    await markShelterWizardDone();
    await setAttendanceResponse("undecided");
    expect(updateState).toHaveBeenCalledWith("api-member", { onboardingPasswordDone: true });
    expect(updateState).toHaveBeenCalledWith("api-member", { shelterWizardDone: true });
    expect(updateState).toHaveBeenCalledWith("api-member", {
      attendanceResponse: "undecided",
    });
    expect(legacyAuth).not.toHaveBeenCalled();
  });
  it("uses the API camp year for a new shelter even when the calendar year differs", async () => {
    createShelter.mockResolvedValue({ shareUrl: null });
    const input = { name: "Desert home", shelter_type: "tent", max_occupants: 2 };
    await createShelterAndMarkWizardDone(input);
    expect(createShelter).toHaveBeenCalledWith("api-member", input, 2027);
  });
  it("rejects local password writes without calling legacy auth for a PlayaOS session", async () => {
    legacyAuth.mockRejectedValueOnce(new Error("Not authenticated"));
    const result = await setPasswordAndMarkDone("long-password");
    expect(result.success).toBe(false);
    expect(result).toMatchObject({
      error: expect.objectContaining({ message: expect.stringContaining("account settings") }),
    });
    expect(legacyAuth).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateState).not.toHaveBeenCalled();
  });
});
