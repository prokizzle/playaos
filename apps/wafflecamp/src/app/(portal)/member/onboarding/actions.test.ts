import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockProfileUpdate = vi.fn();
const mockCampYearUpsert = vi.fn();
const mockShelterInsert = vi.fn();
const mockShelterUpdate = vi.fn();
const mockShelterAssignmentInsert = vi.fn();
const mockUpdateUser = vi.fn();
const mockSendEmail = vi.fn();
const mockCreateCampListShelterListing = vi.fn();

// Service client mocks (for requestJoinShelter)
const mockServiceFrom = vi.fn();
const mockShelterSearch = vi.fn();
const mockOnboardingSearchMembers = vi.fn();
const mockPendingPayerRequest = vi.fn();

vi.mock("@/lib/playaos/request", async () => {
  const { buildMemberShelterOperations } = await import("@/lib/playaos/domains/member-shelters");
  const { requireAuth } = await import("@/lib/errors/helpers");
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

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        getUser: mockGetUser,
        updateUser: mockUpdateUser,
      },
      from: vi.fn((table: string) => {
        if (table === "member_camp_years") {
          return { upsert: mockCampYearUpsert };
        }
        if (table === "shelters") {
          return {
            insert: mockShelterInsert,
            update: mockShelterUpdate,
            select: mockShelterSearch,
          };
        }
        if (table === "shelter_assignments") {
          return {
            insert: mockShelterAssignmentInsert,
            select: mockPendingPayerRequest,
            delete: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockResolvedValue({ error: null }),
                }),
              }),
            }),
          };
        }
        // profiles
        return {
          update: mockProfileUpdate,
          select: mockOnboardingSearchMembers,
        };
      }),
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockServiceFrom,
  })),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}));

vi.mock("../shelter/actions", () => ({
  createShelter: vi.fn(),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/camp-list/client", () => ({
  createCampListShelterListing: (...args: unknown[]) => mockCreateCampListShelterListing(...args),
}));

vi.mock("@/lib/email/templates/ShelterJoinRequestEmail", () => ({
  ShelterJoinRequestEmail: vi.fn(() => null),
}));

vi.mock("@/lib/email/templates/ShelterPayerRequestEmail", () => ({
  ShelterPayerRequestEmail: vi.fn(() => null),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/tokens/shelter-invite", () => ({
  signShelterInviteToken: vi.fn(() => "mock-shelter-token"),
}));

describe("updateRequiredFields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShelterSearch.mockReset();
    mockOnboardingSearchMembers.mockReset();
    mockPendingPayerRequest.mockReset();
  });

  it("updates profile fields and upserts camp year for authenticated user", { timeout: 15_000 }, async () => {
    const userId = "user-456";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
      transport_mode: "personal_vehicle",
    });

    expect(result.success).toBe(true);
    // Profile fields (without transport_mode)
    expect(mockProfileUpdate).toHaveBeenCalledWith({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
    });
    // Camp year upsert with transport_mode
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      { user_id: userId, year: new Date().getFullYear(), transport_mode: "personal_vehicle" },
      { onConflict: "user_id,year" },
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["none"],
      tshirt_size: "S",
      transport_mode: "rv",
    });

    expect(result.success).toBe(false);
  });

  it("returns error when database update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-789" } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: { message: "DB error" } }),
    });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Test",
      last_name: "User",
      phone: "555-0000",
      emergency_contact_name: "Contact",
      emergency_contact_phone: "555-1111",
      dietary_restrictions: ["gluten_free"],
      tshirt_size: "L",
      transport_mode: "burner_bus",
    });

    expect(result.success).toBe(false);
  });

  it("returns error when camp year upsert fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-789" } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    mockCampYearUpsert.mockResolvedValue({ error: { message: "Camp year error" } });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Test",
      last_name: "User",
      phone: "555-0000",
      emergency_contact_name: "Contact",
      emergency_contact_phone: "555-1111",
      dietary_restrictions: ["gluten_free"],
      tshirt_size: "L",
      transport_mode: "burner_bus",
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid transport mode before writing profile or camp year rows", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-789" } } });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Test",
      last_name: "User",
      phone: "555-0000",
      emergency_contact_name: "Contact",
      emergency_contact_phone: "555-1111",
      dietary_restrictions: ["gluten_free"],
      tshirt_size: "L",
      transport_mode: "toString",
    });

    expect(result).toEqual({
      success: false,
      error: "Please select a valid transport mode",
      code: "VALIDATION",
    });
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(mockCampYearUpsert).not.toHaveBeenCalled();
  });
});

describe("setAttendanceResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upserts a member_camp_years row for the authenticated user with the provided response", async () => {
    const userId = "user-123";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { setAttendanceResponse } = await import("./actions");
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(true);
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      {
        user_id: userId,
        year: new Date().getFullYear(),
        attendance_response: "attending",
      },
      { onConflict: "user_id,year" },
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const { setAttendanceResponse } = await import("./actions");
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(false);
  });

  it("rejects invalid attendance response values", async () => {
    const { setAttendanceResponse } = await import("./actions");
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("maybe" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockCampYearUpsert).not.toHaveBeenCalled();
  });

  it("rejects empty string attendance response", async () => {
    const { setAttendanceResponse } = await import("./actions");
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockCampYearUpsert).not.toHaveBeenCalled();
  });

  it("returns error when upsert fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockCampYearUpsert.mockResolvedValue({ error: { message: "upsert failed" } });

    const { setAttendanceResponse } = await import("./actions");
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(false);
  });
});

describe("setPasswordAndMarkDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("success: updates password and marks profile done → returns { success: true }", async () => {
    const userId = "user-pw-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockUpdateUser.mockResolvedValue({ error: null });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });

    const { setPasswordAndMarkDone } = await import("./actions");
    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "securepassword" });
    expect(mockProfileUpdate).toHaveBeenCalledWith({ onboarding_password_done: true });
  });

  it("partial failure: updateUser succeeds but profile update fails → returns failure with compensation message", async () => {
    const userId = "user-pw-2";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockUpdateUser.mockResolvedValue({ error: null });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: { message: "DB error" } }),
    });

    const { setPasswordAndMarkDone } = await import("./actions");
    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(false);
    if (result.success) throw new Error("expected a failure result");
    expect(result.error).toMatch(/Password saved, but we couldn't update your profile/i);
  });

  it("same password: treats 'same password' auth error as success and marks gate done", async () => {
    const userId = "user-pw-same";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockUpdateUser.mockResolvedValue({ error: { message: "New password should be different from the old password" } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });

    const { setPasswordAndMarkDone } = await import("./actions");
    const result = await setPasswordAndMarkDone("samepassword");

    expect(result.success).toBe(true);
    expect(mockProfileUpdate).toHaveBeenCalledWith({ onboarding_password_done: true });
  });

  it("auth error: non-same-password updateUser failure → returns validation failure with friendly message", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-pw-err" } } });
    mockUpdateUser.mockResolvedValue({ error: { message: "Password is too weak" } });

    const { setPasswordAndMarkDone } = await import("./actions");
    const result = await setPasswordAndMarkDone("weakpass1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toMatch(/couldn't update your password/i);
    }
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });

  it("validation: password shorter than 8 chars → returns failure", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-pw-3" } } });

    const { setPasswordAndMarkDone } = await import("./actions");
    const result = await setPasswordAndMarkDone("short");

    expect(result.success).toBe(false);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});

describe("skipPasswordGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets onboarding_password_done: true on the profile → returns { success: true }", async () => {
    const userId = "user-skip-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });

    const { skipPasswordGate } = await import("./actions");
    const result = await skipPasswordGate();

    expect(result.success).toBe(true);
    expect(mockProfileUpdate).toHaveBeenCalledWith({ onboarding_password_done: true });
  });

  it("returns failure when profile update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-skip-2" } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: { message: "Profile update failed" } }),
    });

    const { skipPasswordGate } = await import("./actions");
    const result = await skipPasswordGate();

    expect(result.success).toBe(false);
  });
});

describe("markShelterWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upserts shelter_wizard_done: true in member_camp_years → returns { success: true }", async () => {
    const userId = "user-shelter-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { markShelterWizardDone } = await import("./actions");
    const result = await markShelterWizardDone();

    expect(result.success).toBe(true);
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      { user_id: userId, year: new Date().getFullYear(), shelter_wizard_done: true },
      { onConflict: "user_id,year" },
    );
  });

  it("returns failure when marking shelter wizard done fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-shelter-2" } } });
    mockCampYearUpsert.mockResolvedValue({ error: { message: "Wizard update failed" } });

    const { markShelterWizardDone } = await import("./actions");
    const result = await markShelterWizardDone();

    expect(result.success).toBe(false);
  });
});

describe("createShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("success without Camp List (hasSpaceForOthers: false) → shelter inserted, assignment inserted, wizard done, shareUrl null", async () => {
    const userId = "user-create-1";
    const shelterId = "shelter-new-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Test Shelter",
      shelter_type: "tent",
      max_occupants: 4,
      hasSpaceForOthers: false,
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected a success result");
    expect(result.data).toEqual({ shareUrl: null });
    expect(mockShelterInsert).toHaveBeenCalled();
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(
      expect.objectContaining({ shelter_id: shelterId, user_id: userId, is_owner: true, status: "confirmed" }),
    );
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: userId, shelter_wizard_done: true }),
      { onConflict: "user_id,year" },
    );
    expect(mockCreateCampListShelterListing).not.toHaveBeenCalled();
  });

  it("Camp List failure is non-fatal: hasSpaceForOthers true but Camp List throws → wizard still done, shareUrl null", async () => {
    const userId = "user-create-2";
    const shelterId = "shelter-new-2";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
    mockCreateCampListShelterListing.mockRejectedValue(new Error("Camp List unavailable"));

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Spacious Tent",
      shelter_type: "tent",
      max_occupants: 6,
      hasSpaceForOthers: true,
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected a success result");
    expect(result.data).toEqual({ shareUrl: null });
    expect(mockCampYearUpsert).toHaveBeenCalledWith(expect.objectContaining({ shelter_wizard_done: true }), {
      onConflict: "user_id,year",
    });
  });

  it("returns Camp List share URL when listing creation succeeds", async () => {
    const userId = "user-create-3";
    const shelterId = "shelter-new-3";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
    mockCreateCampListShelterListing.mockResolvedValue({ shareUrl: "https://camp-list.test/shelter" });

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Spacious Tent",
      shelter_type: "tent",
      max_occupants: 6,
      hasSpaceForOthers: true,
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected a success result");
    expect(result.data).toEqual({ shareUrl: "https://camp-list.test/shelter" });
  });

  it("returns failure when shelter insert fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-create-4" } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: null, error: { message: "Shelter insert failed" } }),
      }),
    });

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Broken Tent",
      shelter_type: "tent",
      max_occupants: 2,
    });

    expect(result.success).toBe(false);
  });

  it("returns failure when owner assignment insert fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-create-5" } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "shelter-new-5" }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: { message: "Assignment insert failed" } });

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Broken Assignment Tent",
      shelter_type: "tent",
      max_occupants: 2,
    });

    expect(result.success).toBe(false);
  });

  it("returns failure when wizard completion upsert fails after shelter creation", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-create-6" } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "shelter-new-6" }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: { message: "Wizard upsert failed" } });

    const { createShelterAndMarkWizardDone } = await import("./actions");
    const result = await createShelterAndMarkWizardDone({
      name: "Broken Wizard Tent",
      shelter_type: "tent",
      max_occupants: 2,
    });

    expect(result.success).toBe(false);
  });
});

describe("createRvShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("owner assignment is confirmed, payer/mate assignments are invited", async () => {
    const userId = "user-rv-1";
    const payerId = "payer-1";
    const mateId = "mate-1";
    const shelterId = "rv-shelter-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { createRvShelterAndMarkWizardDone } = await import("./actions");
    const result = await createRvShelterAndMarkWizardDone({
      name: "Big RV",
      rv_length_ft: 30,
      rv_amperage: 50,
      max_occupants: 4,
      rv_dues_payer_user_id: payerId,
      mate_user_ids: [mateId],
    });

    expect(result.success).toBe(true);

    // Owner assignment: confirmed
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(
      expect.objectContaining({ shelter_id: shelterId, user_id: userId, is_owner: true, status: "confirmed" }),
    );

    // Payer assignment: invited with invited_by
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        shelter_id: shelterId,
        user_id: payerId,
        is_owner: false,
        status: "invited",
        invited_by: userId,
      }),
    );

    // Mate assignment: invited with invited_by
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        shelter_id: shelterId,
        user_id: mateId,
        is_owner: false,
        status: "invited",
        invited_by: userId,
      }),
    );

    // Mate's wizard should NOT be marked done (they need to accept first)
    const campYearCalls = mockCampYearUpsert.mock.calls;
    const mateWizardCalls = campYearCalls.filter(
      (call: unknown[]) => (call[0] as { user_id: string }).user_id === mateId,
    );
    expect(mateWizardCalls).toHaveLength(0);

    // Owner's wizard SHOULD be marked done
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: userId, shelter_wizard_done: true }),
      { onConflict: "user_id,year" },
    );
  });

  it("skips current user and payer duplicates in RV mate assignments", async () => {
    const userId = "user-rv-2";
    const payerId = "payer-2";
    const mateId = "mate-2";
    const shelterId = "rv-shelter-2";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { createRvShelterAndMarkWizardDone } = await import("./actions");
    const result = await createRvShelterAndMarkWizardDone({
      name: "Duplicate RV",
      rv_length_ft: 30,
      rv_amperage: 50,
      max_occupants: 4,
      rv_dues_payer_user_id: payerId,
      mate_user_ids: [userId, payerId, mateId],
    });

    expect(result.success).toBe(true);
    expect(mockShelterAssignmentInsert).toHaveBeenCalledTimes(3);
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: mateId }));
  });

  it("creates a Camp List RV listing with null asking price when omitted", async () => {
    const userId = "user-rv-3";
    const shelterId = "rv-shelter-3";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockShelterInsert.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: shelterId }, error: null }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
    mockCreateCampListShelterListing.mockResolvedValue({ shareUrl: "https://camp-list.test/rv" });

    const { createRvShelterAndMarkWizardDone } = await import("./actions");
    const result = await createRvShelterAndMarkWizardDone({
      name: "Shareable RV",
      rv_length_ft: 25,
      rv_amperage: 30,
      max_occupants: 3,
      rv_dues_payer_user_id: null,
      mate_user_ids: [userId],
      hasSpaceForOthers: true,
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected a success result");
    expect(result.data).toEqual({ shareUrl: "https://camp-list.test/rv", shelterId });
    expect(mockCreateCampListShelterListing).toHaveBeenCalledWith(
      expect.objectContaining({ askingPrice: null, shelterType: "rv" }),
    );
  });
});

describe("requestJoinShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("email failure compensates: when sendEmail throws → pending assignment is deleted before returning failure", async () => {
    const userId = "user-join-1";
    const shelterId = "shelter-join-1";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });

    // Insert pending assignment succeeds
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });

    // Service client: requester profile lookup
    const mockServiceSingle = vi.fn();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: mockServiceSingle,
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: {
                  name: "A Shelter",
                  owner_user_id: "owner-1",
                  owner: { name: "Owner", email: "owner@example.com" },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });
    mockServiceSingle.mockResolvedValue({ data: { name: "Requester Name" }, error: null });

    // sendEmail throws
    mockSendEmail.mockRejectedValue(new Error("SMTP failure"));

    // Track the delete chain
    const mockDeleteEq3 = vi.fn().mockResolvedValue({ error: null });
    const mockDeleteEq2 = vi.fn().mockReturnValue({ eq: mockDeleteEq3 });
    const mockDeleteEq1 = vi.fn().mockReturnValue({ eq: mockDeleteEq2 });
    const mockDelete = vi.fn().mockReturnValue({ eq: mockDeleteEq1 });

    // We need to re-mock createClient's shelter_assignments to capture delete
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockImplementation(() =>
      Promise.resolve({
        auth: {
          getUser: mockGetUser,
          updateUser: mockUpdateUser,
        },
        from: vi.fn((table: string) => {
          if (table === "shelter_assignments") {
            return {
              insert: mockShelterAssignmentInsert,
              delete: mockDelete,
            };
          }
          if (table === "member_camp_years") {
            return { upsert: mockCampYearUpsert };
          }
          return { update: mockProfileUpdate };
        }),
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any),
    );

    const { requestJoinShelter } = await import("./actions");
    const result = await requestJoinShelter(shelterId);

    expect(result.success).toBe(false);
    // Compensating delete should have been called
    expect(mockDelete).toHaveBeenCalled();
    expect(mockDeleteEq1).toHaveBeenCalledWith("shelter_id", shelterId);
    expect(mockDeleteEq2).toHaveBeenCalledWith("user_id", userId);
    expect(mockDeleteEq3).toHaveBeenCalledWith("status", "pending");
  });
});

describe("searchShelters and searchMembers", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockShelterSearch.mockReset();
    mockOnboardingSearchMembers.mockReset();
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockImplementation(() =>
      Promise.resolve({
        auth: {
          getUser: mockGetUser,
          updateUser: mockUpdateUser,
        },
        from: vi.fn((table: string) => {
          if (table === "member_camp_years") return { upsert: mockCampYearUpsert };
          if (table === "shelters")
            return { insert: mockShelterInsert, update: mockShelterUpdate, select: mockShelterSearch };
          if (table === "shelter_assignments")
            return { insert: mockShelterAssignmentInsert, select: mockPendingPayerRequest };
          return { update: mockProfileUpdate, select: mockOnboardingSearchMembers };
        }),
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any),
    );
  });

  it("searchShelters maps owner and assignment counts", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockShelterSearch.mockReturnValue({
      ilike: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue({
            data: [
              {
                id: "s1",
                name: "Alpha",
                shelter_type: "tent",
                owner: [{ name: "Owner One" }],
                shelter_assignments: [{ count: 3 }],
              },
            ],
            error: null,
          }),
        }),
      }),
    });

    const { searchShelters } = await import("./actions");
    const result = await searchShelters("Al");

    expect(result).toEqual([
      {
        id: "s1",
        name: "Alpha",
        shelter_type: "tent",
        owner_name: "Owner One",
        current_occupants: 3,
      },
    ]);
  });

  it("searchShelters returns empty array on query error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockShelterSearch.mockReturnValue({
      ilike: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue({ data: null, error: { message: "db down" } }),
        }),
      }),
    });

    const { searchShelters } = await import("./actions");
    const result = await searchShelters("Al");

    expect(result).toEqual([]);
  });

  it("searchShelters maps nullable fields and object owner rows", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockShelterSearch.mockReturnValue({
      ilike: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue({
            data: [
              {
                id: "s2",
                name: null,
                shelter_type: null,
                owner: { name: null },
                shelter_assignments: null,
              },
            ],
            error: null,
          }),
        }),
      }),
    });

    const { searchShelters } = await import("./actions");
    const result = await searchShelters("Al");

    expect(result).toEqual([{ id: "s2", name: "", shelter_type: "", owner_name: null, current_occupants: 0 }]);
  });

  it("searchMembers maps nullable names", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockOnboardingSearchMembers.mockReturnValue({
      ilike: vi.fn().mockReturnValue({
        neq: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue({ data: [{ id: "u1", name: null }], error: null }),
        }),
      }),
    });

    const { searchMembers } = await import("./actions");
    const result = await searchMembers("A");

    expect(result).toEqual([{ id: "u1", name: "" }]);
  });

  it("searchMembers returns [] on query error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockOnboardingSearchMembers.mockReturnValue({
      ilike: vi.fn().mockReturnValue({
        neq: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue({ data: null, error: { message: "db down" } }),
        }),
      }),
    });

    const { searchMembers } = await import("./actions");
    const result = await searchMembers("A");
    expect(result).toEqual([]);
  });
});

describe("requestPayerShelter", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockPendingPayerRequest.mockReset();
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockImplementation(() =>
      Promise.resolve({
        auth: {
          getUser: mockGetUser,
          updateUser: mockUpdateUser,
        },
        from: vi.fn((table: string) => {
          if (table === "member_camp_years") return { upsert: mockCampYearUpsert };
          if (table === "shelters")
            return { insert: mockShelterInsert, update: mockShelterUpdate, select: mockShelterSearch };
          if (table === "shelter_assignments")
            return { insert: mockShelterAssignmentInsert, select: mockPendingPayerRequest };
          return { update: mockProfileUpdate, select: mockOnboardingSearchMembers };
        }),
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any),
    );
  });

  it("returns existing shelter id when payer already has a shelter", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "requester-1" } } });
    mockShelterSearch.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: "shelter-existing" }, error: null }),
        }),
      }),
    });

    const { requestPayerShelter } = await import("./actions");
    const result = await requestPayerShelter("payer-1");

    expect(result).toEqual({ success: true, data: { existingShelterId: "shelter-existing" } });
  });

  it("returns null existingShelterId when pending request already exists", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "requester-1" } } });
    mockShelterSearch.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "pending-1" }, error: null }),
          }),
        }),
      }),
    });

    const { requestPayerShelter } = await import("./actions");
    const result = await requestPayerShelter("payer-1");

    expect(result).toEqual({ success: true, data: { existingShelterId: null } });
    expect(mockShelterAssignmentInsert).not.toHaveBeenCalled();
  });

  it("creates a pending payer request and sends payer email when no shelter exists", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "requester-1" } } });
    mockShelterSearch.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
    const serviceProfileSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { name: "Requester Name" }, error: null })
      .mockResolvedValueOnce({ data: { name: "Payer Name", email: "payer@example.com" }, error: null });
    mockServiceFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: serviceProfileSingle,
        }),
      }),
    }));

    const { requestPayerShelter } = await import("./actions");
    const result = await requestPayerShelter("payer-1");

    expect(result).toEqual({ success: true, data: { existingShelterId: null } });
    expect(mockShelterAssignmentInsert).toHaveBeenCalledWith(
      expect.objectContaining({ requested_payer_user_id: "payer-1", status: "pending" }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "payer@example.com" }));
  });

  it("returns failure when payer shelter lookup fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "requester-1" } } });
    mockShelterSearch.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: "Lookup failed" } }),
        }),
      }),
    });

    const { requestPayerShelter } = await import("./actions");
    const result = await requestPayerShelter("payer-1");

    expect(result.success).toBe(false);
  });

  it("continues when payer request email cannot be sent", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "requester-1" } } });
    mockShelterSearch.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    });
    mockShelterAssignmentInsert.mockResolvedValue({ error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation(() => {
      throw new Error("profile service down");
    });

    const { requestPayerShelter } = await import("./actions");
    const result = await requestPayerShelter("payer-1");

    expect(result).toEqual({ success: true, data: { existingShelterId: null } });
  });
});

describe("pending payer request helpers", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockImplementation(() =>
      Promise.resolve({
        auth: {
          getUser: mockGetUser,
          updateUser: mockUpdateUser,
        },
        from: vi.fn((table: string) => {
          if (table === "shelter_assignments") {
            return {
              select: mockPendingPayerRequest,
              update: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockResolvedValue({ error: null }),
                }),
              }),
              delete: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockResolvedValue({ error: null }),
                }),
              }),
            };
          }
          return { update: mockProfileUpdate, select: mockOnboardingSearchMembers };
        }),
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any),
    );
  });

  it("getPendingPayerRequests maps profile names from joined rows", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "payer-1" } } });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({
          data: [{ id: "a1", user_id: "u1", user: [{ name: "Requester One" }] }],
          error: null,
        }),
      }),
    });

    const { getPendingPayerRequests } = await import("./actions");
    const result = await getPendingPayerRequests();

    expect(result).toEqual([{ assignmentId: "a1", userId: "u1", name: "Requester One" }]);
  });

  it("getPendingPayerRequests maps object profile rows and unknown names", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "payer-1" } } });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({
          data: [{ id: "a1", user_id: "u1", user: { name: null } }],
          error: null,
        }),
      }),
    });

    const { getPendingPayerRequests } = await import("./actions");
    const result = await getPendingPayerRequests();

    expect(result).toEqual([{ assignmentId: "a1", userId: "u1", name: "Unknown" }]);
  });

  it("getPendingPayerRequests returns empty array on query error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "payer-1" } } });
    mockPendingPayerRequest.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: null, error: { message: "db down" } }),
      }),
    });

    const { getPendingPayerRequests } = await import("./actions");
    const result = await getPendingPayerRequests();

    expect(result).toEqual([]);
  });

  it("resolvePendingPayerRequests approves and rejects mixed decisions", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "payer-1" } } });

    const { resolvePendingPayerRequests } = await import("./actions");
    const result = await resolvePendingPayerRequests("shelter-1", [
      { assignmentId: "a-approve", approved: true },
      { assignmentId: "a-reject", approved: false },
    ]);

    expect(result.success).toBe(true);
  });

  it("resolvePendingPayerRequests returns failure when approval update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "payer-1" } } });
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockImplementationOnce(() =>
      Promise.resolve({
        from: vi.fn(() => ({
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ error: { message: "update failed" } }),
            }),
          }),
        })),
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any),
    );

    const { resolvePendingPayerRequests } = await import("./actions");
    const result = await resolvePendingPayerRequests("shelter-1", [{ assignmentId: "a-approve", approved: true }]);

    expect(result.success).toBe(false);
  });
});
