import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    clerkUserId: "clerk-user-123",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "user@test.com",
  }),
}));

// Mock requireAuth
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "user-123", email: "user@test.com", role: "member" }),
}));

// Mock Clerk client
const mockUpdateUser = vi.fn().mockResolvedValue({});
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn().mockResolvedValue({
    users: {
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
  }),
}));

// Mock contracts
vi.mock("@/lib/contracts", () => ({
  assertValidAttendanceResponse: vi.fn((response: string) => {
    if (!["attending", "not_attending", "undecided"].includes(response) || !response) {
      throw new Error(`Invalid attendance response: ${response}`);
    }
  }),
}));

// Mock withErrorHandling
vi.mock("@/lib/errors/handler", () => ({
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
}));

// Mock cache
vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
  },
}));

// Mock upsertCampYear
const mockUpsertCampYear = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
}));

// Drizzle mock helpers
const mockUpdateWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
  },
}));

import {
  markShelterWizardDone,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateRequiredFields,
} from "./actions";

describe("updateRequiredFields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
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
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error("Not authenticated"));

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
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error("Not authenticated"));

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

  it("sets password via Clerk and marks onboarding done", async () => {
    const result = await setPasswordAndMarkDone("securepassword");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith("clerk-user-123", { password: "securepassword" });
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

  it("returns error when Clerk update fails", async () => {
    mockUpdateUser.mockRejectedValueOnce(new Error("Clerk error"));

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
