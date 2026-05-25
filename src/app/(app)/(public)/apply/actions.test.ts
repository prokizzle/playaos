import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(fn: () => T) => fn,
}));

// Mock email so submission tests do not require Resend API key
vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn(() => Promise.resolve({ success: true, id: "mock-id" })),
}));

// Mock email template
vi.mock("@/lib/email/templates/application-received", () => ({
  ApplicationReceivedEmail: vi.fn(() => "mocked-email"),
}));

// Mock Sanity email content (full mock — Sanity client errors without env vars)
vi.mock("@/lib/email/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
    Promise.resolve({
      subject: options.defaultSubject,
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: { APPLICATION_SUBMITTED: "Application Submitted", APPLICATION_DRAFT_SAVED: "Application Draft Saved" },
  track: vi.fn(),
}));

// Mock push notifications
vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock contracts
vi.mock("@playa-os/portal-data/contracts/application-profile-sync", () => ({
  assertApplicationProfileSync: vi.fn(),
}));

// Mock camp config
vi.mock("@playa-os/portal-data/config/camp", () => ({
  getCampBranding: vi.fn(() => ({
    name: "Test Camp",
    givebutterUrl: "https://givebutter.com/test",
    inboundDomain: "mail.example.com",
  })),
}));

// Mock auth helpers (getDefaultOrgId and getPlatformUser used by actions)
vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("org-1"),
}));

const mockGetPlatformUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    id: "supabase-user-123",
    email: "test@example.com",
    firstName: "Test",
    lastName: "User",
  }),
);

vi.mock("@/lib/auth/platform", () => ({
  getPlatformUser: mockGetPlatformUser,
}));

// Mock Supabase admin client — vi.hoisted() ensures these are initialized before vi.mock hoisting
const mockCreateUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null }),
);
const mockGetUserList = vi.hoisted(() => vi.fn().mockResolvedValue({ data: { users: [] }, error: null }));

vi.mock("@playa-os/portal-infra/supabase/admin", () => ({
  buildSupabaseUserMetadata: vi.fn((firstName: string, lastName: string) => {
    const name = `${firstName} ${lastName}`.trim();
    return {
      first_name: firstName || undefined,
      last_name: lastName || undefined,
      name: name || undefined,
    };
  }),
  isDuplicateSupabaseUserError: vi.fn((error: unknown) =>
    Boolean(
      error &&
        typeof error === "object" &&
        "message" in error &&
        typeof (error as { message?: unknown }).message === "string" &&
        ["already", "registered", "exists"].some((token) =>
          (error as { message: string }).message.toLowerCase().includes(token),
        ),
    ),
  ),
}));

vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    auth: {
      admin: {
        createUser: mockCreateUser,
        listUsers: mockGetUserList,
      },
    },
  })),
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn().mockResolvedValue({
    users: {
      createUser: mockCreateUser,
      getUserList: mockGetUserList,
    },
  }),
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockInsertValues = vi.fn().mockResolvedValue(undefined);
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockInsertOnConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
const mockInsertOnConflictDoNothing = vi.fn().mockResolvedValue(undefined);

function resetActionMocks() {
  vi.clearAllMocks();
  mockFindFirst.mockReset();
  mockFindMany.mockReset();
  mockInsertValues.mockReset();
  mockUpdateWhere.mockReset();
  mockInsertOnConflictDoUpdate.mockReset();
  mockInsertOnConflictDoNothing.mockReset();
  mockCreateUser.mockReset();
  mockGetUserList.mockReset();
  mockGetPlatformUser.mockReset();

  mockFindFirst.mockResolvedValue(null);
  mockCreateUser.mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null });
  mockGetUserList.mockResolvedValue({ data: { users: [] }, error: null });
  mockInsertValues.mockResolvedValue(undefined);
  mockInsertOnConflictDoNothing.mockResolvedValue([{ id: "test-profile-uuid" }]);
  mockInsertOnConflictDoUpdate.mockResolvedValue([{ id: "test-app-uuid" }]);
  mockUpdateWhere.mockResolvedValue(undefined);
  mockGetPlatformUser.mockResolvedValue({
    id: "supabase-user-123",
    email: "test@example.com",
    firstName: "Test",
    lastName: "User",
  });
}

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
      applications: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          onConflictDoNothing: (...uargs: unknown[]) => {
            // Real drizzle returns a thenable that also exposes .returning().
            const result = mockInsertOnConflictDoNothing(...uargs);
            return Object.assign(result, {
              returning: () => result,
            });
          },
          onConflictDoUpdate: (...uargs: unknown[]) => {
            // Real drizzle returns a thenable that also exposes .returning(). The shared
            // underlying promise means rejection set via mockRejectedValueOnce still
            // propagates through either await path (saveDraft awaits directly;
            // submitApplicationForOrg chains .returning() to read inserted row ids).
            const result = mockInsertOnConflictDoUpdate(...uargs);
            return Object.assign(result, {
              returning: () => result,
            });
          },
        };
      },
    }),
    update: () => ({
      set: () => ({ where: mockUpdateWhere }),
    }),
  },
}));

import {
  getCurrentUserApplication,
  getDraft,
  getReferrerByCode,
  saveDraft,
  sendMagicLink,
  submitApplication,
} from "./actions";

// Valid test data matching ApplicationFormData schema
const validApplicationData = {
  acknowledged_expectations: true as const,
  first_name: "Test",
  last_name: "User",
  email: "test@example.com",
  phone: "1234567890",
  birthday: "1990-01-15",
  hometown: "Los Angeles, CA",
  how_heard: "Friend referral",
  burning_man_before: "yes" as const,
  shelter_type: "shiftpod_tent" as const,
  ticket_status: "have_ticket" as const,
  build_available: false,
  strike_available: false,
  about_yourself: "x".repeat(50),
  agrees_to_principles: true as const,
};

describe("submitApplication", () => {
  beforeEach(() => {
    resetActionMocks();
    // Default: no existing profile or application
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue([{ id: "test-profile-uuid" }]);
    // submitApplicationForOrg uses .returning() to read the inserted row id, so the
    // upsert mock must yield rows (not undefined) for the happy path to succeed.
    mockInsertOnConflictDoUpdate.mockResolvedValue([{ id: "test-app-uuid" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when first_name is empty", async () => {
    const result = await submitApplication({
      ...validApplicationData,
      first_name: "",
    });

    expect(result).toEqual({ error: "First name is required" });
  });

  it("returns error when last_name is empty", async () => {
    const result = await submitApplication({
      ...validApplicationData,
      last_name: "",
    });

    expect(result).toEqual({ error: "Last name is required" });
  });

  it("returns error when email is invalid", async () => {
    const result = await submitApplication({
      ...validApplicationData,
      email: "invalid-email",
    });

    expect(result).toEqual({ error: "Invalid email address" });
  });

  it("returns error when about_yourself is too short", async () => {
    const result = await submitApplication({
      ...validApplicationData,
      about_yourself: "too short",
    });

    expect(result).toEqual({ error: "Please write at least 50 characters about yourself" });
  });

  it("returns error when application already exists", async () => {
    // First call: profile exists
    // Second call: application exists with non-draft status
    mockFindFirst
      .mockResolvedValueOnce({ id: "existing-id", status: "pending" }) // profile check
      .mockResolvedValueOnce({ status: "pending" }); // application check

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({
      error: "An application already exists for this email",
    });
  });

  it("allows submission when existing application is a draft", async () => {
    // Profile exists with draft application, then getOrCreateUserForEmail returns existing profile
    mockFindFirst
      .mockResolvedValueOnce({ id: "existing-id", status: "pending" }) // profile check in submitApplication
      .mockResolvedValueOnce({ status: "draft" }) // application check - it's a draft, OK
      .mockResolvedValueOnce({ id: "existing-id" }); // getOrCreateUserForEmail finds existing profile

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("uses existing profile when email already has profile", async () => {
    // submitApplication's profiles check returns null (no profile by email for the application check)
    // getOrCreateUserForEmail finds existing profile by email
    mockFindFirst
      .mockResolvedValueOnce(null) // submitApplication: no existing profile
      .mockResolvedValueOnce({ id: "existing-user-id" }); // getOrCreateUserForEmail: existing profile

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("returns success when application submits successfully with new user", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // submitApplication: no existing profile by email
      .mockResolvedValueOnce(null); // getOrCreateUserForEmail: no existing profile, creates new

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
    expect(mockCreateUser).toHaveBeenCalled();
  });
});

describe("getReferrerByCode", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns null when referrer not found", async () => {
    mockFindFirst.mockResolvedValue(null);

    const result = await getReferrerByCode("invalid-code");

    expect(result).toBeNull();
  });

  it("returns referrer with display name", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", name: "John Smith" });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "John Smith" });
  });

  it("handles single name correctly", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", name: "Madonna" });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "Madonna" });
  });
});

describe("saveDraft", () => {
  beforeEach(() => {
    resetActionMocks();
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue([{ id: "test-profile-uuid" }]);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("saves a draft for new user", async () => {
    // getOrCreateUserForEmail: no existing profile, creates new
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await saveDraft("new@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result).toEqual({ success: true });
  });

  it("saves draft when profile already exists", async () => {
    // getOrCreateUserForEmail: existing profile
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });

    const result = await saveDraft("existing@example.com", { first_name: "Test", last_name: "User" }, 2);

    expect(result).toEqual({ success: true });
  });

  it("returns error when Supabase user creation fails", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // no existing profile
    mockCreateUser.mockRejectedValueOnce(new Error("User creation failed"));

    const result = await saveDraft("fail@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft");
  });

  it("uses default name when no name provided", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await saveDraft("test@example.com", {}, 1);

    expect(result).toEqual({ success: true });
  });
});

describe("getDraft", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns null draft when no profile exists", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getDraft("notfound@example.com");

    expect(result).toEqual({ draft: null });
  });

  it("returns null draft when no draft application exists", async () => {
    // Profile exists, then no application
    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce(null); // no application

    const result = await getDraft("user@example.com");

    expect(result).toEqual({ draft: null });
  });

  it("returns draft when found", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce({
        draftStep: 2,
        howHeard: "Friend",
        burningManBefore: true,
        shelterType: "tent",
        shelterMates: "",
        ticketStatus: "need_ticket",
        buildAvailable: false,
        buildSkills: null,
        strikeAvailable: false,
        strikeHelp: null,
        whyJoin: "I want to join",
        socials: null,
        agreesToPrinciples: false,
        burningManExperience: null,
      });

    const result = await getDraft("user@example.com");

    expect(result.draft).not.toBeNull();
    expect(result.draft?.step).toBe(2);
    expect(result.draft?.formData.first_name).toBe("Test");
    expect(result.draft?.formData.last_name).toBe("User");
  });

  it("returns null draft on exception", async () => {
    mockFindFirst.mockRejectedValueOnce(new Error("Database error"));

    const result = await getDraft("test@example.com");

    expect(result).toEqual({ draft: null });
  });

  it("uses 'no' for burning_man_before when burningManBefore is false", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: "1990-01-01",
        homeCity: "Denver",
      })
      .mockResolvedValueOnce({
        draftStep: 1,
        howHeard: "Instagram",
        burningManBefore: false,
        shelterType: "tent",
        shelterMates: "Alice",
        ticketStatus: "have_ticket",
        buildAvailable: null,
        buildSkills: "carpentry",
        strikeAvailable: null,
        strikeHelp: "general",
        whyJoin: "It looks fun",
        socials: null,
        agreesToPrinciples: null,
        burningManExperience: "2022",
      });

    const result = await getDraft("user@example.com");

    expect(result.draft).not.toBeNull();
    expect(result.draft?.formData.burning_man_before).toBe("no");
    expect(result.draft?.formData.build_available).toBe(false);
    expect(result.draft?.formData.strike_available).toBe(false);
    expect(result.draft?.formData.agrees_to_principles).toBe(false);
  });

  it("falls back to empty strings when draft fields are null", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: null,
        lastName: null,
        phone: null,
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce({
        draftStep: null,
        howHeard: null,
        burningManBefore: false,
        shelterType: null,
        shelterMates: null,
        ticketStatus: null,
        buildAvailable: null,
        buildSkills: null,
        strikeAvailable: null,
        strikeHelp: null,
        whyJoin: null,
        socials: null,
        agreesToPrinciples: null,
        burningManExperience: null,
      });

    const result = await getDraft("user@example.com");

    expect(result.draft).not.toBeNull();
    expect(result.draft?.step).toBe(1);
    expect(result.draft?.formData.first_name).toBe("");
    expect(result.draft?.formData.last_name).toBe("");
    expect(result.draft?.formData.phone).toBe("");
    expect(result.draft?.formData.how_heard).toBe("");
    expect(result.draft?.formData.shelter_type).toBeUndefined();
    expect(result.draft?.formData.ticket_status).toBeUndefined();
    expect(result.draft?.formData.about_yourself).toBe("");
  });
});

describe("getCurrentUserApplication", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns no_user when getPlatformUser returns no user", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce(null);

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("no_user");
  });

  it("returns no_application when profile not found", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst.mockResolvedValueOnce(null); // profile not found

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_application", email: "test@example.com", draft: null });
  });

  it("returns no_application when no application exists", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: null,
        homeCity: null,
      }) // profile
      .mockResolvedValueOnce(null); // no application

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_application", email: "test@example.com", draft: null });
  });

  it("returns submitted status for non-draft applications", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce({ status: "pending" });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "submitted", email: "test@example.com", draft: null });
  });

  it("returns error status on exception", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockRejectedValueOnce(new Error("Auth failure"));

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "error", email: null, draft: null });
  });

  it("returns draft with burning_man_before 'yes' when burningManBefore is true", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Test",
        lastName: "User",
        phone: "123",
        birthday: "1990-01-01",
        homeCity: "Austin",
      })
      .mockResolvedValueOnce({
        status: "draft",
        draftStep: 2,
        howHeard: "Friend",
        burningManBefore: true,
        shelterType: "tent",
        shelterMates: "",
        ticketStatus: "have_ticket",
        buildAvailable: true,
        buildSkills: "",
        strikeAvailable: true,
        strikeHelp: "",
        whyJoin: "Excited",
        socials: "",
        agreesToPrinciples: true,
        burningManExperience: "2023",
      });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.draft?.formData.burning_man_before).toBe("yes");
  });

  it("returns draft with null fields falling back to empty strings and defaults", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: null,
        lastName: null,
        phone: null,
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce({
        status: "draft",
        draftStep: null,
        howHeard: null,
        burningManBefore: false,
        shelterType: null,
        shelterMates: null,
        ticketStatus: null,
        buildAvailable: null,
        buildSkills: null,
        strikeAvailable: null,
        strikeHelp: null,
        whyJoin: null,
        socials: null,
        agreesToPrinciples: null,
        burningManExperience: null,
      });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.draft?.formData.burning_man_before).toBe("no");
    expect(result.draft?.formData.build_available).toBe(false);
    expect(result.draft?.formData.strike_available).toBe(false);
    expect(result.draft?.formData.agrees_to_principles).toBe(false);
    expect(result.draft?.formData.phone).toBe("");
    expect(result.draft?.formData.shelter_type).toBeUndefined();
    expect(result.draft?.formData.ticket_status).toBeUndefined();
    expect(result.draft?.formData.about_yourself).toBe("");
    expect(result.draft?.step).toBe(1);
  });
});

describe("sendMagicLink", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns success when called (OTP handled by Supabase on frontend)", async () => {
    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ success: true });
  });

  it("returns success with marketing opt-in when profile does not exist", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // no existing profile

    const result = await sendMagicLink("user@example.com", true);

    expect(result).toEqual({ success: true });
  });

  it("updates profile marketing opt-in when profile exists", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-1" }); // existing profile

    const result = await sendMagicLink("user@example.com", true);

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when database throws", async () => {
    mockFindFirst.mockRejectedValueOnce(new Error("DB connection failed"));

    const result = await sendMagicLink("user@example.com", true);

    expect(result).toEqual({ error: "Failed to send magic link. Please try again." });
  });
});

describe("submitApplication – additional branches", () => {
  beforeEach(() => {
    resetActionMocks();
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue([{ id: "test-profile-uuid" }]);
    mockInsertOnConflictDoUpdate.mockResolvedValue([{ id: "test-app-uuid" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when getOrCreateUserForEmail fails", async () => {
    // No existing profile in submitApplication's check
    mockFindFirst.mockResolvedValueOnce(null);
    // getOrCreateUserForEmail: no existing profile
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase createUser throws a non-duplicate error
    mockCreateUser.mockRejectedValueOnce(new Error("Supabase service unavailable"));

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ error: "Failed to create user" });
  });

  it("handles duplicate Supabase user by finding existing DB profile", async () => {
    // submitApplication: no existing profile
    mockFindFirst.mockResolvedValueOnce(null);
    // getOrCreateUserForEmail: no existing profile initially
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase createUser reports a duplicate user
    mockCreateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "User already registered" },
    });
    // Supabase listUsers returns the existing user
    mockGetUserList.mockResolvedValueOnce({
      data: { users: [{ id: "supabase-existing-id", email: "test@example.com" }] },
      error: null,
    });
    // getOrCreateUserForEmail: finds existing DB profile for the Supabase user
    mockFindFirst.mockResolvedValueOnce({ id: "existing-profile-id" });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("handles duplicate Supabase user by looking up Supabase user when no DB profile", async () => {
    // submitApplication: no existing profile
    mockFindFirst.mockResolvedValueOnce(null);
    // getOrCreateUserForEmail: no existing profile initially
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase createUser reports a duplicate user
    mockCreateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "User already registered" },
    });
    // getOrCreateUserForEmail: no DB profile on retry
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase listUsers returns existing user
    mockGetUserList.mockResolvedValueOnce({
      data: { users: [{ id: "supabase-existing-id", email: "test@example.com" }] },
      error: null,
    });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
    expect(mockGetUserList).toHaveBeenCalled();
  });

  it("returns error when duplicate Supabase user is not found in Supabase or DB", async () => {
    // submitApplication: no existing profile
    mockFindFirst.mockResolvedValueOnce(null);
    // getOrCreateUserForEmail: no existing profile initially
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase createUser reports a duplicate user
    mockCreateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "User already registered" },
    });
    // getOrCreateUserForEmail: no DB profile on retry
    mockFindFirst.mockResolvedValueOnce(null);
    // Supabase listUsers returns empty
    mockGetUserList.mockResolvedValueOnce({ data: { users: [] }, error: null });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ error: "Failed to create user" });
  });

  it("allows submission when existing profile has no application", async () => {
    // Profile exists
    mockFindFirst.mockResolvedValueOnce({ id: "existing-id", status: "pending" });
    // No application for this year
    mockFindFirst.mockResolvedValueOnce(null);
    // getOrCreateUserForEmail: finds existing profile
    mockFindFirst.mockResolvedValueOnce({ id: "existing-id" });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("returns unexpected error when outer try/catch fires", async () => {
    // Make getDefaultOrgId work but then profile query throws
    mockFindFirst.mockRejectedValueOnce(new Error("Unexpected DB failure"));

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ error: "An unexpected error occurred" });
  });
});

describe("getReferrerByCode – additional branches", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns 'Unknown' when referrer name is null", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "member-1", name: null });

    const result = await getReferrerByCode("some-code");

    expect(result).toEqual({ id: "member-1", displayName: "Unknown" });
  });

  it("returns 'Unknown' when referrer name is empty string", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "member-1", name: "" });

    const result = await getReferrerByCode("some-code");

    expect(result).toEqual({ id: "member-1", displayName: "Unknown" });
  });
});

describe("saveDraft – additional branches", () => {
  beforeEach(() => {
    resetActionMocks();
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue([{ id: "test-profile-uuid" }]);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when application upsert fails", async () => {
    // getOrCreateUserForEmail: finds existing profile
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });
    // Application insert throws
    mockInsertOnConflictDoUpdate.mockRejectedValueOnce(new Error("Constraint violation"));

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft");
    expect(result.error).toContain("Constraint violation");
  });

  it("returns error with 'Unknown error' when upsert throws non-Error", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });
    mockInsertOnConflictDoUpdate.mockRejectedValueOnce("string error");

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft: Unknown error");
  });

  it("skips profile update when first_name is missing", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });

    const result = await saveDraft("test@example.com", { last_name: "User" }, 1);

    expect(result).toEqual({ success: true });
    // Profile update should not be called (only insert for the application)
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("skips profile update when last_name is missing", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });

    const result = await saveDraft("test@example.com", { first_name: "Test" }, 1);

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("updates profile when both first and last name provided", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });

    const result = await saveDraft(
      "test@example.com",
      { first_name: "Test", last_name: "User", phone: "555-1234", birthday: "1990-01-01", hometown: "NYC" },
      3,
    );

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error with message when outer catch fires with Error", async () => {
    // Make getOrCreateUserForEmail succeed
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });
    // Application upsert succeeds
    mockInsertOnConflictDoUpdate.mockResolvedValueOnce(undefined);
    // Profile update throws (outer catch)
    mockUpdateWhere.mockRejectedValueOnce(new Error("Profile update failed"));

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft: Profile update failed");
  });

  it("returns error with 'Unknown error' when outer catch fires with non-Error", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-user-id" });
    mockInsertOnConflictDoUpdate.mockResolvedValueOnce(undefined);
    mockUpdateWhere.mockRejectedValueOnce(42);

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft: Unknown error");
  });
});

describe("getCurrentUserApplication – additional branches", () => {
  beforeEach(() => {
    resetActionMocks();
  });

  it("returns no_user when user has no email", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "",
      firstName: "Test",
      lastName: "User",
    });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_user", email: null, draft: null });
  });

  it("returns draft status with form data when application is a draft", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: "Draft",
        lastName: "User",
        phone: "555-0000",
        birthday: "1990-06-15",
        homeCity: "Portland",
      })
      .mockResolvedValueOnce({
        status: "draft",
        draftStep: 3,
        howHeard: "Social media",
        burningManBefore: false,
        burningManExperience: null,
        shelterType: "van",
        shelterMates: "My friend",
        ticketStatus: "looking",
        buildAvailable: true,
        buildSkills: "Carpentry",
        strikeAvailable: true,
        strikeHelp: "Loading trucks",
        whyJoin: "I love community",
        socials: "@draft_user",
        agreesToPrinciples: true,
      });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.email).toBe("test@example.com");
    expect(result.draft).not.toBeNull();
    expect(result.draft?.step).toBe(3);
    expect(result.draft?.formData.first_name).toBe("Draft");
    expect(result.draft?.formData.last_name).toBe("User");
    expect(result.draft?.formData.phone).toBe("555-0000");
    expect(result.draft?.formData.birthday).toBe("1990-06-15");
    expect(result.draft?.formData.hometown).toBe("Portland");
    expect(result.draft?.formData.how_heard).toBe("Social media");
    expect(result.draft?.formData.burning_man_before).toBe("no");
    expect(result.draft?.formData.shelter_type).toBe("van");
    expect(result.draft?.formData.shelter_mates).toBe("My friend");
    expect(result.draft?.formData.ticket_status).toBe("looking");
    expect(result.draft?.formData.build_available).toBe(true);
    expect(result.draft?.formData.build_skills).toBe("Carpentry");
    expect(result.draft?.formData.strike_available).toBe(true);
    expect(result.draft?.formData.strike_help).toBe("Loading trucks");
    expect(result.draft?.formData.about_yourself).toBe("I love community");
    expect(result.draft?.formData.socials).toBe("@draft_user");
    expect(result.draft?.formData.agrees_to_principles).toBe(true);
  });

  it("returns draft with step 1 when draftStep is null", async () => {
    const { getPlatformUser } = await import("@/lib/auth/platform");
    vi.mocked(getPlatformUser).mockResolvedValueOnce({
      id: "supabase-user-1",
      email: "test@example.com",
      firstName: "Test",
      lastName: "User",
    });

    mockFindFirst
      .mockResolvedValueOnce({
        id: "user-1",
        firstName: null,
        lastName: null,
        phone: null,
        birthday: null,
        homeCity: null,
      })
      .mockResolvedValueOnce({
        status: "draft",
        draftStep: null,
        howHeard: null,
        burningManBefore: null,
        burningManExperience: null,
        shelterType: null,
        shelterMates: null,
        ticketStatus: null,
        buildAvailable: null,
        buildSkills: null,
        strikeAvailable: null,
        strikeHelp: null,
        whyJoin: null,
        socials: null,
        agreesToPrinciples: null,
      });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.draft?.step).toBe(1);
    expect(result.draft?.formData.first_name).toBe("");
    expect(result.draft?.formData.burning_man_before).toBe("no");
    expect(result.draft?.formData.build_available).toBe(false);
    expect(result.draft?.formData.strike_available).toBe(false);
    expect(result.draft?.formData.agrees_to_principles).toBe(false);
  });
});
