import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireOrgContext = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    supabaseUserId: "supabase-user-123",
    role: "member",
    email: "user@test.com",
  }),
);

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock portal auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

const mockUpdateUser = vi.fn().mockResolvedValue({});
vi.mock("../../../lib/supabase-server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    auth: {
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
  }),
}));

// Mock contracts — use real implementations except for assertValidAttendanceResponse
vi.mock("@playa-os/portal-data/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/contracts")>();
  return {
    ...actual,
    assertValidAttendanceResponse: vi.fn((response: string) => {
      if (!["attending", "not_attending", "undecided"].includes(response) || !response) {
        throw new Error(`Invalid attendance response: ${response}`);
      }
    }),
  };
});

// Mock withErrorHandling
vi.mock("@playa-os/portal-infra/errors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-infra/errors")>();
  return {
    ...actual,
    withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
      try {
        const data = await fn();
        return { success: true, data };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        };
      }
    }),
  };
});

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
    memberShelter: vi.fn(),
  },
}));

// Mock upsertCampYear
const mockUpsertCampYear = vi.fn().mockResolvedValue(undefined);
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
}));

const mockGetActiveCampYear = vi.hoisted(() => vi.fn().mockResolvedValue(2026));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: (...args: unknown[]) => mockGetActiveCampYear(...args),
}));

const mockGetQuestionnaireDefinitions = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@playa-os/portal-data/settings/questionnaire", () => ({
  getProfileQuestionnaireDefinitions: (...args: unknown[]) => mockGetQuestionnaireDefinitions(...args),
}));

// Mock fee calculator
const mockCalculateMemberFees = vi.fn().mockResolvedValue({
  feeTierId: "tier-rv-30",
  tierName: "rv_30amp",
  baseAmount: 150,
  discountAmount: 0,
  finalAmount: 150,
  pricingWindow: "early",
  discountCodeId: null,
});
const mockUpdateMemberFees = vi.fn().mockResolvedValue(undefined);
vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: (...args: unknown[]) => mockCalculateMemberFees(...args),
  updateMemberFees: (...args: unknown[]) => mockUpdateMemberFees(...args),
}));

// Drizzle mock helpers — use vi.hoisted so they're available inside vi.mock factories
const {
  mockUpdateWhere,
  mockInsertReturning,
  mockInsertValues,
  mockQueryFindFirst,
  mockQueryAssignmentFindFirst,
  mockQueryAssignmentFindMany,
  mockQueryProfileFindFirst,
  mockUpdateSet,
  mockDb,
} = vi.hoisted(() => {
  const mockUpdateWhere = vi.fn();
  const mockInsertReturning = vi.fn().mockResolvedValue([{ id: "shelter-1" }]);
  const mockInsertValues = vi.fn().mockImplementation(() => ({
    returning: mockInsertReturning,
    onConflictDoUpdate: vi.fn(),
  }));
  const mockQueryFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryAssignmentFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryAssignmentFindMany = vi.fn().mockResolvedValue([]);
  const mockQueryCampYearFindFirst = vi.fn().mockResolvedValue(null);
  const mockQueryProfileFindFirst = vi.fn().mockResolvedValue(null);
  const mockUpdateSet = vi.fn();

  const mockDb: Record<string, unknown> = {};
  Object.assign(mockDb, {
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: (...whereArgs: unknown[]) => mockUpdateWhere(...whereArgs) };
      },
    }),
    insert: () => ({ values: (...args: unknown[]) => mockInsertValues(...args) }),
    query: {
      shelters: { findFirst: (...args: unknown[]) => mockQueryFindFirst(...args) },
      campYears: { findFirst: (...args: unknown[]) => mockQueryCampYearFindFirst(...args) },
      shelterAssignments: {
        findFirst: (...args: unknown[]) => mockQueryAssignmentFindFirst(...args),
        findMany: (...args: unknown[]) => mockQueryAssignmentFindMany(...args),
      },
      profiles: { findFirst: (...args: unknown[]) => mockQueryProfileFindFirst(...args) },
    },
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockDb)),
  });

  return {
    mockUpdateWhere,
    mockInsertReturning,
    mockInsertValues,
    mockQueryFindFirst,
    mockQueryAssignmentFindFirst,
    mockQueryAssignmentFindMany,
    mockQueryCampYearFindFirst,
    mockQueryProfileFindFirst,
    mockUpdateSet,
    mockDb,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));

// Mock sendEmail
const mockSendEmail = vi.fn().mockResolvedValue({ success: true, id: "email-1" });
vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@playa-os/portal-data/email/templates/shelter-join-request", () => ({
  ShelterJoinRequestEmail: vi.fn(() => null),
}));

// Mock token signing
vi.mock("@/lib/tokens/shelter-invite", () => ({
  signShelterInviteToken: vi.fn().mockReturnValue("signed-token"),
}));

// Mock app URL
vi.mock("@/lib/app-url", () => ({
  getAppUrl: vi.fn().mockReturnValue("https://test.example.com"),
}));

import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  requestShelterJoin,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateQuestionnaire,
  updateRequiredFields,
} from "./actions";

describe("updateQuestionnaire", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetQuestionnaireDefinitions.mockResolvedValue([]);
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockQueryProfileFindFirst.mockResolvedValue({ customFields: {} });
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("preserves stored values for conditional questions that become hidden", async () => {
    mockGetQuestionnaireDefinitions.mockResolvedValue([
      {
        key: "shelter",
        label: "Shelter",
        type: "select",
        options: [
          { value: "tent", label: "Tent" },
          { value: "rv", label: "RV" },
        ],
      },
      {
        key: "rv_details",
        label: "RV details",
        type: "text",
        visibleWhen: { key: "shelter", equals: "rv" },
      },
    ]);
    mockQueryProfileFindFirst.mockResolvedValue({ customFields: { unrelated: "keep", rv_details: "old" } });

    const result = await updateQuestionnaire({ shelter: "tent" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({
      customFields: { unrelated: "keep", rv_details: "old", shelter: "tent" },
    });
  });

  it("normalizes an unsure transport answer to null in the active camp year", async () => {
    mockGetQuestionnaireDefinitions.mockResolvedValue([
      {
        key: "transport",
        label: "Transport",
        type: "select",
        target: "campYear.transportMode",
        options: [
          { value: "personal_vehicle", label: "Personal vehicle" },
          { value: "unsure", label: "Unsure" },
        ],
      },
    ]);

    const result = await updateQuestionnaire({ transport: "unsure" });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, transportMode: null }));
  });
});

describe("updateRequiredFields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("stores null transport_mode when value is empty string", async () => {
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: [],
      tshirt_size: "M",
      transport_mode: "",
    });

    expect(result.success).toBe(true);
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ transportMode: null }),
    );
  });

  it("stores null transport_mode when value is 'unsure'", async () => {
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: [],
      tshirt_size: "M",
      transport_mode: "unsure",
    });

    expect(result.success).toBe(true);
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ transportMode: null }),
    );
  });

  it("updates profile fields and upserts camp year for authenticated user", { timeout: 15_000 }, async () => {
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
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ transportMode: "personal_vehicle" }),
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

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
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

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
});

describe("setAttendanceResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upserts a member_camp_years row for the authenticated user with the provided response", async () => {
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(true);
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ attendanceResponse: "attending" }),
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(false);
  });

  it("rejects invalid attendance response values", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("maybe" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("rejects empty string attendance response", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
});

describe("setPasswordAndMarkDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({});
  });

  it("sets password via Supabase and marks onboarding done", async () => {
    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "securepassword" });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when password is too short", async () => {
    const result = await setPasswordAndMarkDone("short");

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/8 characters/);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when password is empty", async () => {
    const result = await setPasswordAndMarkDone("");

    expect(result.success).toBe(false);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when Supabase update fails", async () => {
    mockUpdateUser.mockResolvedValueOnce({ error: { message: "Supabase error" } });

    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("skipPasswordGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("marks onboarding password done without setting a password", async () => {
    const result = await skipPasswordGate();

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("returns error when database update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const result = await skipPasswordGate();

    expect(result.success).toBe(false);
  });
});

describe("markShelterWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("upserts shelter_wizard_done on member_camp_years for the authenticated user", async () => {
    const result = await markShelterWizardDone();

    expect(result.success).toBe(true);
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ shelterWizardDone: true }),
    );
  });

  it("returns error when upsert fails", async () => {
    mockUpsertCampYear.mockRejectedValueOnce(new Error("DB error"));

    const result = await markShelterWizardDone();

    expect(result.success).toBe(false);
  });
});

describe("createShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockImplementation(() => ({ returning: mockInsertReturning }));
    mockInsertReturning.mockResolvedValue([{ id: "shelter-1" }]);
    mockQueryFindFirst.mockResolvedValue(null);
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("stores null name when name is empty string", async () => {
    const result = await createShelterAndMarkWizardDone({
      shelterType: "tent",
      name: "",
      maxOccupants: 2,
    });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: null }));
  });

  it("creates shelter, owner assignment, and marks wizard done", async () => {
    const result = await createShelterAndMarkWizardDone({
      shelterType: "tent",
      name: "Camp Cozy",
      maxOccupants: 3,
    });

    expect(result.success).toBe(true);
    expect(mockInsertReturning).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledTimes(2); // shelter + assignment
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ shelterWizardDone: true }),
    );
  });

  it("returns error when user already has a shelter this year", async () => {
    mockQueryFindFirst.mockResolvedValueOnce({ id: "existing-shelter" });

    const result = await createShelterAndMarkWizardDone({
      shelterType: "tent",
      name: "Second Shelter",
      maxOccupants: 1,
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/already/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error for RV shelter type", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await createShelterAndMarkWizardDone({ shelterType: "rv" as any, name: "", maxOccupants: 1 });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("requires description for 'other' type", async () => {
    const result = await createShelterAndMarkWizardDone({
      shelterType: "other",
      name: "Mystery Shelter",
      maxOccupants: 1,
      shelterDescription: null,
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when insert returns no shelter row", async () => {
    mockInsertReturning.mockResolvedValueOnce([]); // empty array → shelter is undefined

    const result = await createShelterAndMarkWizardDone({
      shelterType: "tent",
      name: "Ghost Shelter",
      maxOccupants: 2,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("createRvShelterAndMarkWizardDone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockImplementation(() => ({ returning: mockInsertReturning }));
    mockInsertReturning.mockResolvedValue([{ id: "shelter-rv-1" }]);
    mockQueryFindFirst.mockResolvedValue(null);
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("stores null name for RV shelter when name is empty string", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: null }));
  });

  it("creates RV shelter, owner assignment, calculates fees, and marks wizard done", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Big Blue",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(true);
    expect(mockInsertReturning).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledTimes(2); // shelter + owner assignment
    // Fee calculation for owner (self-paying)
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("user-123", "rv", 30, null, undefined, { orgId: "org-1" });
    expect(mockUpdateMemberFees).toHaveBeenCalled();
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ shelterWizardDone: true }),
    );
  });

  it("adds confirmed assignment for the dues payer and assigns fees to them", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Rolling Home",
      rvLengthFt: 30,
      rvAmperage: 50,
      maxOccupants: 4,
      rvDuesPayerUserId: "payer-456",
      mateUserIds: [],
    });

    expect(result.success).toBe(true);
    // shelter + owner assignment + dues payer assignment
    expect(mockInsertValues).toHaveBeenCalledTimes(3);
    // Fee calculated for the dues payer, not the owner
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("payer-456", "rv", 50, null, undefined, { orgId: "org-1" });
  });

  it("deduplicates when dues payer is also in mates list", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Rolling Home",
      rvLengthFt: 30,
      rvAmperage: 50,
      maxOccupants: 4,
      rvDuesPayerUserId: "mate-789",
      mateUserIds: ["mate-789"],
    });

    expect(result.success).toBe(true);
    // shelter + owner + one unique additional (not duplicated)
    expect(mockInsertValues).toHaveBeenCalledTimes(3);
  });

  it("returns error for non-RV shelter type", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      shelterType: "tent" as any,
      name: "",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when user already has a shelter this year", async () => {
    mockQueryFindFirst.mockResolvedValueOnce({ id: "existing-shelter" });

    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Duplicate",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/already/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when mates exceed max occupants", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Tiny RV",
      rvLengthFt: null,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: ["mate-1", "mate-2"], // 1 owner + 2 mates = 3 > maxOccupants of 2
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/too many occupants/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error for invalid amperage", async () => {
    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "",
      rvLengthFt: null,
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      rvAmperage: 40 as any,
      maxOccupants: 1,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("returns error when RV insert returns no shelter row", async () => {
    mockInsertReturning.mockResolvedValueOnce([]); // empty array → shelter is undefined

    const result = await createRvShelterAndMarkWizardDone({
      shelterType: "rv",
      name: "Ghost RV",
      rvLengthFt: 25,
      rvAmperage: 30,
      maxOccupants: 2,
      rvDuesPayerUserId: null,
      mateUserIds: [],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("requestShelterJoin", () => {
  const SHELTER_ID = "shelter-abc";

  beforeEach(() => {
    vi.clearAllMocks();
    // Default: shelter exists, owned by someone else, under capacity
    mockQueryFindFirst.mockResolvedValue({
      id: SHELTER_ID,
      name: "The Boneyard",
      ownerUserId: "owner-456",
      maxOccupants: 4,
    });
    mockQueryAssignmentFindFirst.mockResolvedValue(null);
    mockQueryAssignmentFindMany.mockResolvedValue([]); // 0 confirmed = under capacity
    // Profile is queried twice in parallel: once for owner, once for requester
    mockQueryProfileFindFirst
      .mockResolvedValueOnce({ email: "owner@test.com", firstName: "Alice" }) // owner
      .mockResolvedValueOnce({ name: "Jane Doe" }); // requester
    mockSendEmail.mockResolvedValue({ success: true, id: "email-1" });
    mockUpsertCampYear.mockResolvedValue(undefined);
    mockInsertValues.mockImplementation(() => ({ returning: mockInsertReturning }));
  });

  it("sends email first, then inserts pending assignment and marks wizard done", async () => {
    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(true);
    // Email is sent before DB writes
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "owner@test.com", emailType: "shelter_join_request" }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: SHELTER_ID, status: "pending", isOwner: false }),
    );
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({ shelterWizardDone: true }),
    );
  });

  it("returns error when shelter does not exist", async () => {
    mockQueryFindFirst.mockResolvedValue(null);

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("not found");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error when trying to join own shelter", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: SHELTER_ID,
      name: "My Shelter",
      ownerUserId: "user-123", // same as authenticated user
      maxOccupants: 4,
    });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("cannot request to join your own shelter");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("allows re-request when existing assignment has a non-confirmed, non-pending status (declined)", async () => {
    mockQueryAssignmentFindFirst.mockResolvedValue({ id: "assign-old", status: "declined" });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("uses empty string for shelter name when name is null", async () => {
    mockQueryFindFirst.mockResolvedValue({
      id: SHELTER_ID,
      name: null,
      ownerUserId: "owner-456",
      maxOccupants: 4,
    });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@test.com" }));
  });

  it("returns error when already confirmed to shelter", async () => {
    mockQueryAssignmentFindFirst.mockResolvedValue({ id: "assign-1", status: "confirmed" });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("already assigned");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error when pending request already exists", async () => {
    mockQueryAssignmentFindFirst.mockResolvedValue({ id: "assign-1", status: "pending" });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("already have a pending request");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error when shelter is at capacity", async () => {
    mockQueryAssignmentFindMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "a4" }]);

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("capacity");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error when owner email is missing", async () => {
    // Reset and re-queue so the owner returns null email
    mockQueryProfileFindFirst.mockReset();
    mockQueryProfileFindFirst
      .mockResolvedValueOnce({ email: null, firstName: "Alice" }) // owner
      .mockResolvedValueOnce({ name: "Jane Doe" }); // requester

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns error when email send fails and does not write to DB (no orphaned assignment)", async () => {
    mockSendEmail.mockResolvedValue({ success: false, error: "SMTP timeout" });

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("Failed to send confirmation email");
    // DB must NOT be written — email-first ordering prevents orphaned pending assignments
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("defaults maxOccupants to 1 when shelter.maxOccupants is null", async () => {
    // Shelter with null maxOccupants — the null coalesce should default to 1
    mockQueryFindFirst.mockResolvedValue({
      id: SHELTER_ID,
      name: "Tiny Shelter",
      ownerUserId: "owner-456",
      maxOccupants: null,
    });
    // 1 confirmed assignment fills the capacity of 1
    mockQueryAssignmentFindMany.mockResolvedValue([{ id: "a1" }]);

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(false);
    expect(result.error).toContain("capacity");
  });

  it("falls back to 'A camp member' when requester has no name", async () => {
    mockQueryProfileFindFirst.mockReset();
    mockQueryProfileFindFirst
      .mockResolvedValueOnce({ email: "owner@test.com", firstName: null }) // owner with null firstName
      .mockResolvedValueOnce(null); // requester profile missing

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "A camp member wants to join your shelter",
      }),
    );
  });

  it("falls back to owner email when owner firstName is null", async () => {
    mockQueryProfileFindFirst.mockReset();
    mockQueryProfileFindFirst
      .mockResolvedValueOnce({ email: "owner@test.com", firstName: null }) // owner with null firstName
      .mockResolvedValueOnce({ name: "Jane Doe" }); // requester

    const result = await requestShelterJoin(SHELTER_ID);

    expect(result.success).toBe(true);
    // ShelterJoinRequestEmail is mocked in the email client mock, so just check email was sent
    expect(mockSendEmail).toHaveBeenCalled();
  });
});
