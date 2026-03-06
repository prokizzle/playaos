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
vi.mock("@/lib/sanity/email-content", () => ({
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
vi.mock("@/lib/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock contracts
vi.mock("@/lib/contracts/application-profile-sync", () => ({
  assertApplicationProfileSync: vi.fn(),
}));

// Mock camp config
vi.mock("@/config/camp", () => ({
  getCampBranding: vi.fn(() => ({
    name: "Test Camp",
    givebutterUrl: "https://givebutter.com/test",
    inboundDomain: "mail.example.com",
  })),
}));

// Mock Clerk auth (getDefaultOrgId and requireAuth used by actions)
vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("org-1"),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "user-123", email: "test@example.com", role: "member" }),
}));

// Mock Clerk client — vi.hoisted() ensures these are initialized before vi.mock hoisting
const mockCreateUser = vi.hoisted(() => vi.fn().mockResolvedValue({ id: "clerk-new-user" }));
const mockGetUserList = vi.hoisted(() => vi.fn().mockResolvedValue({ data: [] }));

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
          onConflictDoNothing: mockInsertOnConflictDoNothing,
          onConflictDoUpdate: mockInsertOnConflictDoUpdate,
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
    vi.clearAllMocks();
    // Default: no existing profile or application
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ id: "clerk-new-user" });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue(undefined);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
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
    vi.clearAllMocks();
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
    vi.clearAllMocks();
    mockFindFirst.mockResolvedValue(null);
    mockCreateUser.mockResolvedValue({ id: "clerk-new-user" });
    mockInsertValues.mockResolvedValue(undefined);
    mockInsertOnConflictDoNothing.mockResolvedValue(undefined);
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

  it("returns error when Clerk user creation fails", async () => {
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
    vi.clearAllMocks();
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
});

describe("getCurrentUserApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns no_user when requireAuth returns no user", async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await getCurrentUserApplication();

    // Should catch error and return error status
    expect(["no_user", "error"]).toContain(result.status);
  });

  it("returns no_application when profile not found", async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockResolvedValueOnce({ id: "user-1", email: "test@example.com", role: "member" });

    mockFindFirst.mockResolvedValueOnce(null); // profile not found

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_application", email: "test@example.com", draft: null });
  });

  it("returns no_application when no application exists", async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockResolvedValueOnce({ id: "user-1", email: "test@example.com", role: "member" });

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
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockResolvedValueOnce({ id: "user-1", email: "test@example.com", role: "member" });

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
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error("Auth failure"));

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "error", email: null, draft: null });
  });
});

describe("sendMagicLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success when called (magic link handled by Clerk on frontend)", async () => {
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
});
