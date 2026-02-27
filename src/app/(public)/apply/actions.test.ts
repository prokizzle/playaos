import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/headers
vi.mock("next/headers", () => ({
  headers: vi.fn(() => Promise.resolve({ get: () => "http://localhost:3000" })),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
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
  getEmailSendProps: vi.fn(
    (_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
      Promise.resolve({
        subject: options.defaultSubject,
        baseContent: {
          logoImage: "",
          logoText: "Camp",
          footerText: "Camp Theme Camp",
          footerUrl: "https://example.com",
          footerUrlText: "example.com",
          noreplyText: "Do not reply.",
          contactEmail: "info@example.com",
        },
        templateContent: null,
      }),
  ),
}));

// Mock analytics (transitively imports brevo which reads env at module level)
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

// Shared mock functions
const mockSelectSingle = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();

// Create a chainable mock for Supabase queries
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.select = vi.fn(() => chain);
  chain.insert = vi.fn(() => chain);
  chain.update = vi.fn(() => chain);
  chain.upsert = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.in = vi.fn(() => chain);
  chain.ilike = vi.fn(() => chain);
  chain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));
  chain.single = mockSelectSingle;

  return chain;
}

// Mock Supabase client — each from() returns a fresh chain so multiple
// queries in one function each get their own .single() call from the shared mock queue
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    return Promise.resolve({
      from: vi.fn(() => {
        const chain = createChainableMock();
        return chain;
      }),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() => Promise.resolve({ error: null })),
      },
    });
  }),
  createServiceClient: vi.fn(() => {
    return {
      from: vi.fn(() => {
        const chain = createChainableMock();
        chain.insert = mockInsert;
        chain.update = mockUpdate;
        chain.upsert = mockUpsert;
        return chain;
      }),
      auth: {
        admin: {
          createUser: vi.fn(() =>
            Promise.resolve({
              data: { user: { id: "new-user-id" } },
              error: null,
            }),
          ),
        },
      },
    };
  }),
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
    mockSelectSingle.mockResolvedValue({ data: null, error: null });
    mockUpsert.mockResolvedValue({ data: null, error: null });
    mockUpdate.mockReturnValue({
      eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
    });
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
    mockSelectSingle
      .mockResolvedValueOnce({ data: { id: "existing-id", status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({
      error: "An application already exists for this email",
    });
  });

  it("allows submission when existing application is a draft", async () => {
    // Profile exists with draft application
    mockSelectSingle
      .mockResolvedValueOnce({ data: { id: "existing-id", status: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { status: "draft" }, error: null }); // Draft status

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("uses existing profile when email already has profile (getOrCreateUserForEmail skips createUser)", async () => {
    // First single: submitApplication's profiles check (no existing profile by email)
    // Second single: getOrCreateUserForEmail's profiles check - return existing so we skip createUser
    mockSelectSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "existing-user-id" }, error: null });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });

  it("returns error when user creation fails", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        admin: {
          createUser: vi.fn(() =>
            Promise.resolve({
              data: null,
              error: { message: "User creation failed" },
            }),
          ),
        },
      },
    });

    const result = await submitApplication(validApplicationData);

    expect(result?.error).toContain("Failed to create user");
  });

  it("returns error when application upsert fails", async () => {
    mockUpsert.mockResolvedValueOnce({ data: null, error: { message: "Database error", code: "500" } });

    const result = await submitApplication(validApplicationData);

    expect(result?.error).toContain("Failed to create application");
  });

  it("handles unexpected errors", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => {
        throw new Error("Unexpected database failure");
      }),
      auth: {
        admin: {
          createUser: vi.fn(),
        },
      },
    });

    const result = await submitApplication(validApplicationData);

    expect(result?.error).toBe("An unexpected error occurred");
  });

  it("returns success when application submits successfully", async () => {
    mockSelectSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "user-1" }, error: null });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });
  });
});

describe("getReferrerByCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when referrer not found", async () => {
    mockSelectSingle.mockResolvedValue({ data: null, error: null });

    const result = await getReferrerByCode("invalid-code");

    expect(result).toBeNull();
  });

  it("returns referrer with display name", async () => {
    mockSelectSingle.mockResolvedValue({
      data: { id: "member-1", name: "John Smith" },
      error: null,
    });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "John Smith" });
  });

  it("handles single name correctly", async () => {
    mockSelectSingle.mockResolvedValue({
      data: { id: "member-1", name: "Madonna" },
      error: null,
    });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "Madonna" });
  });
});

describe("saveDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectSingle.mockResolvedValue({ data: null, error: null });
    mockUpsert.mockResolvedValue({ data: null, error: null });
    mockUpdate.mockReturnValue({
      eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
    });
  });

  it("saves a draft for new user", async () => {
    const result = await saveDraft("new@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result).toEqual({ success: true });
  });

  it("returns error when user creation fails", async () => {
    // Import and mock the createServiceClient to make admin.createUser fail
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        admin: {
          createUser: vi.fn(() =>
            Promise.resolve({
              data: null,
              error: { message: "User creation failed" },
            }),
          ),
        },
      },
    });

    const result = await saveDraft("fail@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft");
  });

  it("returns error when application upsert fails", async () => {
    mockUpsert.mockResolvedValueOnce({ data: null, error: { message: "Upsert failed", code: "500" } });

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft");
  });

  it("handles unexpected errors", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => {
        throw new Error("Unexpected error");
      }),
      auth: {
        admin: {
          createUser: vi.fn(),
        },
      },
    });

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Failed to save draft");
  });

  it("updates profile when name is provided", async () => {
    const result = await saveDraft("test@example.com", { first_name: "John", last_name: "Doe", phone: "555-1234" }, 2);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("uses default name when no name provided", async () => {
    const result = await saveDraft("test@example.com", {}, 1);

    expect(result).toEqual({ success: true });
  });
});

describe("getDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null draft when no profile exists", async () => {
    mockSelectSingle.mockResolvedValue({ data: null, error: null });

    const result = await getDraft("notfound@example.com");

    expect(result).toEqual({ draft: null });
  });

  it("returns null draft when no draft application exists", async () => {
    // Profile exists
    mockSelectSingle
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: "123" },
        error: null,
      })
      // No application
      .mockResolvedValueOnce({ data: null, error: null });

    const result = await getDraft("user@example.com");

    expect(result).toEqual({ draft: null });
  });

  it("returns draft when found", async () => {
    // Profile exists
    mockSelectSingle
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: "123" },
        error: null,
      })
      // Draft application exists
      .mockResolvedValueOnce({
        data: {
          status: "draft",
          draft_step: 2,
          how_heard: "Friend",
          burning_man_before: true,
          shelter_type: "tent",
          shelter_mates: "",
          ticket_status: "need_ticket",
          build_available: false,
          build_arrival: null,
          build_skills: null,
          strike_available: false,
          strike_departure: null,
          strike_help: null,
          why_join: "I want to join",
          agrees_to_principles: false,
        },
        error: null,
      });

    const result = await getDraft("user@example.com");

    expect(result.draft).not.toBeNull();
    expect(result.draft?.step).toBe(2);
    expect(result.draft?.formData.first_name).toBe("Test");
    expect(result.draft?.formData.last_name).toBe("User");
  });

  it("returns null draft on exception", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => {
        throw new Error("Database error");
      }),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getDraft("test@example.com");

    expect(result).toEqual({ draft: null });
  });
});

describe("getCurrentUserApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns no_user when not authenticated", async () => {
    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_user", email: null, draft: null });
  });

  it("returns no_application when profile not found", async () => {
    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() =>
          Promise.resolve({ data: { user: { id: "user-1", email: "test@example.com" } }, error: null }),
        ),
      },
    });
    const serviceChain = createChainableMock();
    serviceChain.single = vi.fn().mockResolvedValue({ data: null, error: null });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_application", email: "test@example.com", draft: null });
  });

  it("returns no_application when no application exists", async () => {
    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() =>
          Promise.resolve({ data: { user: { id: "user-1", email: "test@example.com" } }, error: null }),
        ),
      },
    });
    const serviceChain = createChainableMock();
    serviceChain.single = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: "123" },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "no_application", email: "test@example.com", draft: null });
  });

  it("returns submitted status for non-draft applications", async () => {
    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() =>
          Promise.resolve({ data: { user: { id: "user-1", email: "test@example.com" } }, error: null }),
        ),
      },
    });
    const serviceChain = createChainableMock();
    serviceChain.single = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: "123" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "submitted", email: "test@example.com", draft: null });
  });

  it("returns draft with form data when draft exists", async () => {
    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() =>
          Promise.resolve({ data: { user: { id: "user-1", email: "test@example.com" } }, error: null }),
        ),
      },
    });
    const serviceChain = createChainableMock();
    serviceChain.single = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: "123" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          status: "draft",
          draft_step: 2,
          how_heard: "Friend",
          burning_man_before: true,
          shelter_type: "tent",
          shelter_mates: "",
          ticket_status: "need_ticket",
          build_available: false,
          build_arrival: null,
          build_skills: null,
          strike_available: false,
          strike_departure: null,
          strike_help: null,
          why_join: "I want to join",
          agrees_to_principles: false,
        },
        error: null,
      });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.email).toBe("test@example.com");
    expect(result.draft?.step).toBe(2);
    expect(result.draft?.formData.first_name).toBe("Test");
  });

  it("returns draft with null optional fields using fallbacks", async () => {
    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() =>
          Promise.resolve({ data: { user: { id: "user-1", email: "test@example.com" } }, error: null }),
        ),
      },
    });
    const serviceChain = createChainableMock();
    serviceChain.single = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: "Test", last_name: "User", phone: null },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          status: "draft",
          draft_step: 1,
          how_heard: null,
          burning_man_before: null,
          shelter_type: null,
          shelter_mates: null,
          ticket_status: null,
          build_available: null,
          build_arrival: null,
          build_skills: null,
          strike_available: null,
          strike_departure: null,
          strike_help: null,
          why_join: null,
          agrees_to_principles: null,
        },
        error: null,
      });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.draft?.formData.build_available).toBe(false);
    expect(result.draft?.formData.strike_available).toBe(false);
    expect(result.draft?.formData.agrees_to_principles).toBe(false);
    expect(result.draft?.formData.socials).toBe("");
  });

  it("returns error status on exception", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => {
          throw new Error("Auth failure");
        }),
      },
    });

    const result = await getCurrentUserApplication();

    expect(result).toEqual({ status: "error", email: null, draft: null });
  });
});

describe("sendMagicLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success when magic link is sent", async () => {
    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ success: true });
  });

  it("returns error when OTP fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() => Promise.resolve({ error: { message: "Rate limited" } })),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ error: "Failed to send magic link. Please try again." });
  });

  it("handles unexpected errors", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        signInWithOtp: vi.fn(() => {
          throw new Error("Network error");
        }),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ error: "Failed to send magic link. Please try again." });
  });
});
