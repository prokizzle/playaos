import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/errors/logger", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    logError: vi.fn(),
  };
});

// Mock Storyblok email content (submitApplication sends application_received with CMS props)
vi.mock("@/lib/storyblok/email-content", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    getEmailSendProps: vi.fn(
      (_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
        Promise.resolve({
          subject: options.defaultSubject,
          baseContent: {
            logoImage: "",
            logoText: "🧇 Waffles & House",
            footerText: "Waffles & House Theme Camp",
            footerUrl: "https://wafflecamp.com",
            footerUrlText: "wafflecamp.com",
            noreplyText: "Do not reply.",
            contactEmail: "info@wafflecamp.com",
          },
          templateContent: null,
        }),
    ),
  };
});

// Shared mock functions
const mockSelectSingle = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();
// Kept separate from mockSelectSingle so the guard queries added by
// refuseIfEstablishedAccount do not shift the .single() ordering the existing
// tests depend on. Defaults to "no such profile", i.e. an ordinary new applicant.
/** Shared by every `.maybeSingle()` lookup, so rows of several tables flow through it. */
interface MaybeSingleResult {
  data: Record<string, unknown> | null;
  error: { message: string } | null;
}
const mockSelectMaybeSingle = vi.fn(() => Promise.resolve<MaybeSingleResult>({ data: null, error: null }));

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
  chain.maybeSingle = mockSelectMaybeSingle;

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

import { sendEmail } from "@/lib/email/client";
import { logError } from "@/lib/errors/logger";
import { getEmailSendProps } from "@/lib/storyblok/email-content";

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
  about_yourself: `**Why Burning Man:** ${"x".repeat(50)}\n\n**What I'll bring:** ${"x".repeat(50)}`,
  agrees_to_principles: true as const,
};

const flushAsyncWork = async () => {
  await Promise.resolve();
  await Promise.resolve();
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

    expect(result).toEqual({ error: "Please write at least a few sentences in each field (50 characters minimum)" });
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
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ birthday: "1990-01-15" }), {
      onConflict: "user_id,year",
    });
  });

  it("still succeeds when applicant confirmation content lookup fails", async () => {
    const getEmailSendPropsMock = vi.mocked(getEmailSendProps);
    const logErrorMock = vi.mocked(logError);

    getEmailSendPropsMock.mockImplementationOnce(() => Promise.reject(new Error("cms failed")));

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });

    await flushAsyncWork();

    expect(
      logErrorMock.mock.calls.some((call) => {
        const [, context] = call;
        return (
          typeof context === "object" &&
          context !== null &&
          "action" in context &&
          context.action === "applicantConfirmationEmail"
        );
      }),
    ).toBe(true);
  });

  it("still succeeds when email send rejects", async () => {
    const sendEmailMock = vi.mocked(sendEmail);
    const logErrorMock = vi.mocked(logError);

    sendEmailMock.mockRejectedValueOnce(new Error("send failed"));

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ success: true });

    await flushAsyncWork();

    expect(
      logErrorMock.mock.calls.some((call) => {
        const [, context] = call;
        return (
          typeof context === "object" &&
          context !== null &&
          "action" in context &&
          context.action === "applicantConfirmationEmail"
        );
      }),
    ).toBe(true);
  });
});

describe("getReferrerByCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Restore the shared default so the guard queries in other suites still see
    // "no such profile".
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it("returns null when referrer not found", async () => {
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await getReferrerByCode("invalid-code");

    expect(result).toBeNull();
  });

  it("returns referrer with display name", async () => {
    mockSelectMaybeSingle.mockResolvedValue({
      data: { id: "member-1", name: "John Smith" },
      error: null,
    });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "John Smith" });
  });

  it("handles single name correctly", async () => {
    mockSelectMaybeSingle.mockResolvedValue({
      data: { id: "member-1", name: "Madonna" },
      error: null,
    });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "Madonna" });
  });

  it("returns 'Unknown' as displayName when referrer name is null", async () => {
    mockSelectMaybeSingle.mockResolvedValue({ data: { id: "member-1", name: null }, error: null });

    const result = await getReferrerByCode("valid-code");

    expect(result).toEqual({ id: "member-1", displayName: "Unknown" });
  });

  it("logs and returns null on a lookup failure rather than treating it as no referrer", async () => {
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: { message: "connection reset" } });

    const result = await getReferrerByCode("valid-code");

    expect(result).toBeNull();
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.objectContaining({ message: "connection reset" }),
      expect.objectContaining({ action: "getReferrerByCode" }),
    );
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
    const result = await saveDraft(
      "new@example.com",
      { first_name: "Test", last_name: "User", birthday: "1990-01-15" },
      1,
    );

    expect(result).toEqual({ success: true });
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ birthday: "1990-01-15" }), {
      onConflict: "user_id,year",
    });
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

  it("uses 'Unknown error' when a non-Error is thrown", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      from: vi.fn(() => {
        throw "string error";
      }),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await saveDraft("test@example.com", { first_name: "Test", last_name: "User" }, 1);

    expect(result.error).toContain("Unknown error");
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
          birthday: "1990-01-15",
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
    expect(result.draft?.formData.birthday).toBe("1990-01-15");
  });

  it("returns draft with null optional fields using fallbacks", async () => {
    mockSelectSingle
      .mockResolvedValueOnce({
        data: { id: "user-1", first_name: null, last_name: null, phone: null, birthday: null, home_city: null },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          status: "draft",
          draft_step: null,
          how_heard: null,
          burning_man_before: false,
          burning_man_experience: null,
          shelter_type: null,
          shelter_mates: null,
          ticket_status: null,
          build_available: null,
          build_skills: null,
          strike_available: null,
          strike_help: null,
          why_join: null,
          socials: null,
          agrees_to_principles: null,
        },
        error: null,
      });

    const result = await getDraft("user@example.com");

    expect(result.draft?.step).toBe(1);
    expect(result.draft?.formData.burning_man_before).toBe("no");
    expect(result.draft?.formData.first_name).toBe("");
    expect(result.draft?.formData.birthday).toBe("");
    expect(result.draft?.formData.birthday_month).toBe("");
    expect(result.draft?.formData.birthday_day).toBe("");
    expect(result.draft?.formData.birthday_year).toBe("");
    expect(result.draft?.formData.build_available).toBe(false);
    expect(result.draft?.formData.agrees_to_principles).toBe(false);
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
    expect(result.draft?.formData.birthday).toBe("");
    expect(result.draft?.formData.birthday_month).toBe("");
    expect(result.draft?.formData.birthday_day).toBe("");
    expect(result.draft?.formData.birthday_year).toBe("");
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

  it("uses fallbacks for null profile names and null draft_step (branches 66/67/68)", async () => {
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
        // null first_name/last_name → hits branches 67 arm 1 and 68 arm 1
        data: { id: "user-1", first_name: null, last_name: null, phone: null, birthday: null, home_city: null },
        error: null,
      })
      .mockResolvedValueOnce({
        // null draft_step → hits branch 66 arm 1 (falls back to 1)
        data: {
          status: "draft",
          draft_step: null,
          how_heard: null,
          burning_man_before: null,
          shelter_type: null,
          shelter_mates: null,
          ticket_status: null,
          build_available: null,
          build_skills: null,
          strike_available: null,
          strike_help: null,
          why_join: null,
          agrees_to_principles: null,
          burning_man_experience: null,
          socials: null,
        },
        error: null,
      });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => serviceChain),
      auth: { admin: { createUser: vi.fn() } },
    });

    const result = await getCurrentUserApplication();

    expect(result.status).toBe("draft");
    expect(result.draft?.step).toBe(1); // draft_step null → fallback 1
    expect(result.draft?.formData.first_name).toBe(""); // null → ""
    expect(result.draft?.formData.last_name).toBe(""); // null → ""
  });
});

describe("sendMagicLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  });

  it("returns success when magic link is sent", async () => {
    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ success: true });
  });

  it("creates a missing auth user before sending a login-only magic link", async () => {
    const mockSignInWithOtp = vi.fn(() => Promise.resolve({ error: null }));
    const mockCreateUser = vi.fn(() =>
      Promise.resolve({
        data: { user: { id: "new-user-id" } },
        error: null,
      }),
    );
    const mockProfileUpdateEq = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const mockProfileUpdate = vi.fn(() => ({ eq: mockProfileUpdateEq }));

    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: mockSignInWithOtp,
      },
    });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => {
        const chain = createChainableMock();
        chain.update = mockProfileUpdate;
        return chain;
      }),
      auth: {
        admin: {
          createUser: mockCreateUser,
        },
      },
    });
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: null });
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await sendMagicLink("new-user@example.com", true, "Jane", "Doe");

    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "new-user@example.com",
      email_confirm: false,
      user_metadata: {
        name: "Jane Doe",
        phone: "",
        email_marketing_opt_in: true,
        auth_flow: "apply",
      },
    });
    expect(mockProfileUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        first_name: "Jane",
        last_name: "Doe",
        phone: "",
        referral_code: expect.any(String),
      }),
    );
    expect(mockProfileUpdateEq).toHaveBeenCalledWith("id", "new-user-id");
    expect(mockSignInWithOtp).toHaveBeenCalledWith({
      email: "new-user@example.com",
      options: {
        emailRedirectTo: "http://localhost:3000/auth/callback",
        data: {
          name: "Jane Doe",
          email_marketing_opt_in: true,
          auth_flow: "apply",
        },
        shouldCreateUser: false,
        captchaToken: undefined,
      },
    });
    expect(result).toEqual({ success: true });
  });

  it("does not create a user when the applicant already has a profile", async () => {
    const mockSignInWithOtp = vi.fn(() => Promise.resolve({ error: null }));
    const mockCreateUser = vi.fn();

    const { createClient, createServiceClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: mockSignInWithOtp,
      },
    });
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        admin: {
          createUser: mockCreateUser,
        },
      },
    });
    mockSelectSingle.mockResolvedValueOnce({ data: { id: "existing-profile-id" }, error: null });

    const result = await sendMagicLink("existing-user@example.com", false, "Jamie", "Camper");

    expect(mockCreateUser).not.toHaveBeenCalled();
    expect(mockSignInWithOtp).toHaveBeenCalledWith({
      email: "existing-user@example.com",
      options: {
        emailRedirectTo: "http://localhost:3000/auth/callback",
        data: {
          name: "Jamie Camper",
          auth_flow: "apply",
        },
        shouldCreateUser: false,
        captchaToken: undefined,
      },
    });
    expect(result).toEqual({ success: true });
  });

  it("skips user creation and still sends OTP when firstName contains invalid characters", async () => {
    const result = await sendMagicLink("user@example.com", false, "<script>", "Valid");

    expect(result).toEqual({ success: true });
  });

  it("returns generic error when OTP fails for a non-rate-limit reason", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() => Promise.resolve({ error: { message: "Server error", code: "server_error" } })),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result).toEqual({ error: "Failed to send magic link. Please try again.", errorCode: "unknown" });
  });

  it("returns rate-limit code and message when Supabase returns over_email_send_rate_limit", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() =>
          Promise.resolve({
            error: { message: "email rate limit exceeded", code: "over_email_send_rate_limit", status: 429 },
          }),
        ),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result.errorCode).toBe("rate_limited");
    expect(result.error).toMatch(/wait/i);
  });

  it("treats HTTP 429 from Supabase as a rate limit even without the explicit code", async () => {
    // Defensive: Supabase has shipped a few different shapes for this error
    // over time. Status 429 alone is enough.
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() => Promise.resolve({ error: { message: "Too many requests", status: 429 } })),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result.errorCode).toBe("rate_limited");
  });

  it("returns captcha_required code when Supabase rejects an invalid captcha token", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() => Promise.resolve({ error: { message: "captcha verification failed" } })),
      },
    });

    const result = await sendMagicLink("user@example.com");

    expect(result.errorCode).toBe("captcha_required");
    expect(result.error).toMatch(/verification/i);
  });

  it("returns email_undeliverable code when Supabase SMTP rejects the address (WAFFLES-ADMIN-5K)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: vi.fn(() =>
          Promise.resolve({
            error: { code: "unexpected_failure", status: 500, message: "Error sending confirmation email" },
          }),
        ),
      },
    });

    const result = await sendMagicLink("bounces@example.com");

    expect(result.errorCode).toBe("email_undeliverable");
    expect(result.error).toMatch(/deliver/i);
  });

  it("forwards captchaToken to supabase.auth.signInWithOtp", async () => {
    const mockSignInWithOtp = vi.fn(() => Promise.resolve({ error: null }));
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        signInWithOtp: mockSignInWithOtp,
      },
    });

    await sendMagicLink("user@example.com", false, undefined, undefined, "turnstile-token-abc");

    expect(mockSignInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ captchaToken: "turnstile-token-abc" }),
      }),
    );
  });

  it("handles unexpected thrown errors with the generic fallback", async () => {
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

    expect(result).toEqual({ error: "Failed to send magic link. Please try again.", errorCode: "unknown" });
  });

  it("uses fallback appUrl when NEXT_PUBLIC_APP_URL is not set (branch 86 arm 1)", async () => {
    // Un-stub env so NEXT_PUBLIC_APP_URL is undefined → falls back to "https://wafflecamp.com"
    vi.unstubAllEnvs();
    delete process.env.NEXT_PUBLIC_APP_URL;
    const result = await sendMagicLink("user@example.com");
    expect(result).toEqual({ success: true });
  });

  it("updates existing profile marketing opt-in when marketingOptIn=true and profile exists (branch 88 arm 0)", async () => {
    const mockProfileUpdateEq = vi.fn(() => Promise.resolve({ data: null, error: null }));
    const mockProfileUpdate = vi.fn(() => ({ eq: mockProfileUpdateEq }));

    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => {
        const chain = createChainableMock();
        chain.update = mockProfileUpdate;
        return chain;
      }),
      auth: { admin: { createUser: vi.fn() } },
    });

    // getProfileByEmail returns existing profile → branch 88 arm 0 (TRUE)
    mockSelectSingle.mockResolvedValueOnce({ data: { id: "existing-id" }, error: null });

    const result = await sendMagicLink("existing@example.com", true);

    expect(mockProfileUpdate).toHaveBeenCalledWith(expect.objectContaining({ email_marketing_opt_in: true }));
    expect(mockProfileUpdateEq).toHaveBeenCalledWith("id", "existing-id");
    expect(result).toEqual({ success: true });
  });

  it("returns error when getOrCreateUserForEmail fails (branch 96 arm 0)", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    (createServiceClient as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      from: vi.fn(() => createChainableMock()),
      auth: {
        admin: {
          createUser: vi.fn(() => Promise.resolve({ data: null, error: { message: "Auth service down" } })),
        },
      },
    });
    // No existing profile → getOrCreateUserForEmail tries createUser, fails → { error: ... }
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await sendMagicLink("user@example.com", false, "Jane", "Doe");

    expect(result).toEqual({ error: "Failed to send magic link. Please try again.", errorCode: "unknown" });
  });
});

// ---------------------------------------------------------------------------
// Public-route account takeover guards
//
// Everything in this module runs on /apply — a public route — through
// createServiceClient(), so RLS is off and the caller is anonymous by design.
// The email therefore arrives as an argument, which means it is attacker-chosen.
// ---------------------------------------------------------------------------
describe("established-account guard on the public apply surface", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  const REFUSAL = "That email is already registered. Please sign in instead of applying.";

  it("refuses to submit an application against a member's email", async () => {
    // Before this guard, a member with no current-year application sailed past
    // the existing check and had profiles.status forced to "pending", which
    // drops them out of the member portal entirely.
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: { role: "member" }, error: null });

    const result = await submitApplication({ ...validApplicationData, email: "member@waffles.local" });

    expect(result).toEqual({ error: REFUSAL });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("refuses to submit an application against an admin's email", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: { role: "admin" }, error: null });

    const result = await submitApplication({ ...validApplicationData, email: "admin@waffles.local" });

    expect(result).toEqual({ error: REFUSAL });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("refuses to save a draft against a member's email", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: { role: "member" }, error: null });

    const result = await saveDraft("member@waffles.local", { first_name: "Mallory", last_name: "Attacker" }, 1);

    expect(result).toEqual({ error: REFUSAL });
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("does not reveal a member's details through getDraft", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: { role: "member" }, error: null });
    // Stage a profile and a draft row so the UNGUARDED version would return the
    // member's name, phone, birthday and home city. Without this the test would
    // pass either way and prove nothing.
    mockSelectSingle
      .mockResolvedValueOnce({
        data: {
          id: "member-1",
          first_name: "Real",
          last_name: "Member",
          phone: "555-0100",
          birthday: "1990-01-15",
          home_city: "Oakland, CA",
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { draft_step: 2, why_join: "private answer" }, error: null });

    const result = await getDraft("member@waffles.local");

    expect(result).toEqual({ draft: null });
    expect(JSON.stringify(result)).not.toContain("555-0100");
    expect(JSON.stringify(result)).not.toContain("Oakland");
  });

  it("refuses to reset an already-submitted application back to draft", async () => {
    // saveDraft's upsert is keyed on (user_id, year) and hardcodes status
    // "draft", so without this it wiped a submitted application's answers.
    mockSelectMaybeSingle
      .mockResolvedValueOnce({ data: null, error: null }) // not an established account
      .mockResolvedValueOnce({ data: { status: "submitted" }, error: null }); // but already submitted
    mockSelectSingle.mockResolvedValueOnce({ data: { id: "applicant-1" }, error: null });

    const result = await saveDraft("applicant@example.com", { first_name: "A", last_name: "B" }, 2);

    expect(result).toEqual({ error: "An application has already been submitted for this email." });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("still lets a genuine new applicant through", async () => {
    // role "applicant" is not established — the 577 real applicants in
    // production must remain able to use this flow.
    mockSelectMaybeSingle
      .mockResolvedValueOnce({ data: { role: "applicant" }, error: null }) // guard: not established
      .mockResolvedValueOnce({ data: null, error: null }); // no application yet
    mockSelectSingle.mockResolvedValueOnce({ data: { id: "applicant-1" }, error: null });
    mockUpsert.mockResolvedValueOnce({ error: null });
    mockUpdate.mockReturnValueOnce({ eq: vi.fn(() => Promise.resolve({ error: null })) });

    const result = await saveDraft("newcomer@example.com", { first_name: "New", last_name: "Comer" }, 1);

    expect(result).toEqual({ success: true });
    expect(mockUpsert).toHaveBeenCalled();
  });
});

describe("established-account guard fails closed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  const UNAVAILABLE = "We could not process that right now. Please try again shortly.";

  it("refuses to submit when the profile lookup errors", async () => {
    // Treating a lookup failure as "no such profile" would reopen the hole on an
    // unauthenticated route for as long as the database is unhappy.
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "connection reset" } });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ error: UNAVAILABLE });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("refuses to save a draft when the profile lookup errors", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "connection reset" } });

    const result = await saveDraft("someone@example.com", { first_name: "A", last_name: "B" }, 1);

    expect(result).toEqual({ error: UNAVAILABLE });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("returns no draft when the profile lookup errors", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "connection reset" } });

    const result = await getDraft("someone@example.com");

    expect(result).toEqual({ draft: null });
  });
});

describe("saveDraft existing-application guard fails closed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it("refuses rather than resetting a submitted application when the lookup errors", async () => {
    // An unreadable row must not be read as "no application" — that would let
    // the upsert below reset a submitted application to draft, which is exactly
    // what this guard exists to prevent.
    mockSelectMaybeSingle
      .mockResolvedValueOnce({ data: null, error: null }) // not an established account
      .mockResolvedValueOnce({ data: null, error: { message: "connection reset" } });
    mockSelectSingle.mockResolvedValueOnce({ data: { id: "applicant-1" }, error: null });

    const result = await saveDraft("applicant@example.com", { first_name: "A", last_name: "B" }, 1);

    expect(result).toEqual({ error: "We could not process that right now. Please try again shortly." });
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});

describe("established-account guard treats an unset role as unknown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it("refuses when the profile exists but has no role", async () => {
    // profiles.role is nullable (00022, no NOT NULL). An unset role means
    // "unknown", not "not established" — so it must fail closed like the rest.
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: { role: null }, error: null });

    const result = await submitApplication(validApplicationData);

    expect(result).toEqual({ error: "We could not process that right now. Please try again shortly." });
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
