vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { buildCommunicationsDomain } = await import("@/lib/playaos/domains/communications");
    return {
      communications: buildCommunicationsDomain(() => {
        throw new Error("legacy");
      }, "legacy"),
    };
  },
}));

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAuth,
  mockRequireProfileRole,
  mockInvalidateAdminEmailDelivery,
  mockIsRetryable,
  mockRerenderEmail,
  mockSendEmail,
  mockSingle,
  mockSelectEq,
  mockSelect,
  mockFrom,
  mockUpdateEq,
  mockUpdate,
} = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockRequireProfileRole: vi.fn(),
  mockInvalidateAdminEmailDelivery: vi.fn(),
  mockIsRetryable: vi.fn(),
  mockRerenderEmail: vi.fn(),
  mockSendEmail: vi.fn(),
  mockSingle: vi.fn(),
  mockSelectEq: vi.fn(),
  mockSelect: vi.fn(),
  mockFrom: vi.fn(),
  mockUpdateEq: vi.fn(),
  mockUpdate: vi.fn(),
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: mockRequireAuth,
}));

vi.mock("@/lib/queries", () => ({
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  requireProfileRole: mockRequireProfileRole,
}));

vi.mock("@/lib/cache/invalidate", () => ({
  invalidate: {
    adminEmailDelivery: mockInvalidateAdminEmailDelivery,
  },
}));

vi.mock("@/lib/contracts/emails", () => ({
  requireEmailType: vi.fn(),
}));

vi.mock("@/lib/email/retry-registry", () => ({
  isRetryable: mockIsRetryable,
  rerenderEmail: mockRerenderEmail,
  getRetryableTemplateIds: () => ["application_status_invite", "application_received"],
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: mockSendEmail,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

import { dismissQueuedEmail, retryAllFailed, retryEmail } from "./actions";

// ---------------------------------------------------------------------------
// Helpers for retryEmail tests
// ---------------------------------------------------------------------------

function _buildRetryMocks(
  logData: Record<string, unknown> | null,
  fetchError: Error | null = null,
  markError: Error | null = null,
) {
  const single = vi.fn().mockResolvedValue({ data: logData, error: fetchError });
  const fetchEq = vi.fn().mockReturnValue({ single });
  const fetchSelect = vi.fn().mockReturnValue({ eq: fetchEq });

  const markEq = vi.fn().mockResolvedValue({ error: markError });
  const markUpdate = vi.fn().mockReturnValue({ eq: markEq });

  let fromCallCount = 0;
  const from = vi.fn((table: string) => {
    if (table !== "email_logs") return {};
    fromCallCount += 1;
    return fromCallCount === 1 ? { select: fetchSelect } : { update: markUpdate };
  });

  return { from, single, markUpdate };
}

// ---------------------------------------------------------------------------
// Helpers for dismissQueuedEmail tests
// ---------------------------------------------------------------------------

function _buildDismissMocks(
  dismissData: { id: string }[] | null = [{ id: "email-1" }],
  dismissError: Error | null = null,
) {
  const dismissSelect = vi.fn().mockResolvedValue({ data: dismissData, error: dismissError });
  const dismissEq2 = vi.fn().mockReturnValue({ select: dismissSelect });
  const dismissEq1 = vi.fn().mockReturnValue({ eq: dismissEq2 });
  const dismissUpdate = vi.fn().mockReturnValue({ eq: dismissEq1 });

  const from = vi.fn((table: string) => {
    if (table !== "email_logs") return {};
    return { update: dismissUpdate };
  });

  return { from, dismissUpdate };
}

describe("admin email delivery actions authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockRequireProfileRole.mockResolvedValue("admin");

    mockSelectEq.mockReturnValue({ single: mockSingle });
    mockSelect.mockReturnValue({ eq: mockSelectEq });

    mockUpdateEq.mockResolvedValue({ error: null, data: [{ id: "email-1" }] });
    mockUpdate.mockReturnValue({ eq: mockUpdateEq });

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select: mockSelect,
          update: mockUpdate,
        };
      }
      return {};
    });
  });

  it("blocks retryEmail for non-admin users before reading email logs", async () => {
    mockRequireProfileRole.mockRejectedValue(new Error("Insufficient role"));

    const result = await retryEmail("email-1");

    expect(result).toEqual({
      success: false,
      error: "Insufficient role",
    });
    expect(mockFrom).not.toHaveBeenCalledWith("email_logs");
    expect(mockRerenderEmail).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockInvalidateAdminEmailDelivery).not.toHaveBeenCalled();
  });

  it("blocks dismissQueuedEmail for non-admin users before mutating email logs", async () => {
    mockRequireProfileRole.mockRejectedValue(new Error("Insufficient role"));

    const result = await dismissQueuedEmail("email-1");

    expect(result).toEqual({
      success: false,
      error: "Insufficient role",
    });
    expect(mockFrom).not.toHaveBeenCalledWith("email_logs");
    expect(mockInvalidateAdminEmailDelivery).not.toHaveBeenCalled();
  });
});

describe("retryEmail behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockRequireProfileRole.mockResolvedValue("admin");
    mockRerenderEmail.mockResolvedValue({ subject: "Retry subject", react: "mock-react" });
    mockSendEmail.mockResolvedValue({ success: true });
    mockIsRetryable.mockReturnValue(true);
  });

  it("returns error when email log is missing", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: null, error: { message: "not found" } }),
            })),
          })),
        };
      }
      return {};
    });

    const result = await retryEmail("email-missing");
    expect(result).toEqual({ success: false, error: "Email log entry not found" });
  });

  it("retries failed email logs and invalidates admin delivery cache", async () => {
    const log = {
      id: "email-1",
      status: "failed",
      template_id: "application_status_invite",
      template_variables: { firstName: "Alex" },
      recipient_email: "alex@example.com",
      user_id: "member-1",
      email_type: "application_status_invite",
    };

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        const updateBuilder = {
          eq: vi.fn(() => updateBuilder),
          select: vi.fn().mockResolvedValue({ data: [{ id: "email-1" }], error: null }),
        };
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: log, error: null }),
            })),
          })),
          update: vi.fn(() => updateBuilder),
        };
      }
      return {};
    });

    const result = await retryEmail("email-1");
    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRerenderEmail).toHaveBeenCalledWith("application_status_invite", { firstName: "Alex" });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alex@example.com",
        subject: "Retry subject",
        memberId: "member-1",
        emailType: "application_status_invite",
      }),
    );
    expect(mockInvalidateAdminEmailDelivery).toHaveBeenCalled();
  });

  it("rejects retry when status is neither failed nor queued", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: "email-2",
                  status: "sent",
                  template_id: "application_status_invite",
                  template_variables: {},
                  recipient_email: "user@example.com",
                  user_id: "member-1",
                  email_type: "application_status_invite",
                },
                error: null,
              }),
            })),
          })),
        };
      }
      return {};
    });

    const result = await retryEmail("email-2");
    expect(result).toEqual({ success: false, error: "Only failed or queued emails can be retried" });
  });

  it("rejects retry when template_id is missing", async () => {
    mockIsRetryable.mockReturnValue(false);

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: "email-3",
                  status: "failed",
                  template_id: null,
                  template_variables: {},
                  recipient_email: "user@example.com",
                  user_id: "member-1",
                  email_type: "application_status_invite",
                },
                error: null,
              }),
            })),
          })),
        };
      }
      return {};
    });

    const result = await retryEmail("email-3");
    expect(result).toEqual({ success: false, error: "Email not eligible for retry" });
  });

  it("rejects retry when recipient_email is missing", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: "email-4",
                  status: "failed",
                  template_id: "application_status_invite",
                  template_variables: {},
                  recipient_email: null,
                  user_id: "member-1",
                  email_type: "application_status_invite",
                },
                error: null,
              }),
            })),
          })),
        };
      }
      return {};
    });

    const result = await retryEmail("email-4");
    expect(result).toEqual({ success: false, error: "Email not eligible for retry" });
  });
});

describe("retryAllFailed behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockRequireProfileRole.mockResolvedValue("admin");
    mockRerenderEmail.mockResolvedValue({ subject: "Retry subject", react: "mock-react" });
    mockSendEmail.mockResolvedValue({ success: true });
    mockIsRetryable.mockReturnValue(true);
  });

  const mockRetryAllQuery = (logs: Record<string, unknown>[] | null, error: Error | null = null) => {
    const limit = vi.fn().mockResolvedValue({ data: logs, error });
    const order = vi.fn().mockReturnValue({ limit });
    const notFilter = vi.fn().mockReturnValue({ order });
    const inFilter2 = vi.fn().mockReturnValue({ not: notFilter });
    const inFilter = vi.fn().mockReturnValue({ in: inFilter2 });
    const select = vi.fn().mockReturnValue({ in: inFilter });
    const updateBuilder = {
      eq: vi.fn(() => updateBuilder),
      select: vi.fn().mockResolvedValue({ data: [{ id: "email-1" }], error: null }),
    };

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          select,
          update: vi.fn(() => updateBuilder),
        };
      }
      return {};
    });

    return { limit, order, inFilter, select };
  };

  it("returns zero counts when there are no failed or queued emails", async () => {
    mockRetryAllQuery([]);

    const result = await retryAllFailed();

    expect(result).toEqual({ success: true, data: { retried: 0, skipped: 0 } });
    expect(mockInvalidateAdminEmailDelivery).not.toHaveBeenCalled();
  });

  it("returns fetch errors before retrying emails", async () => {
    mockRetryAllQuery(null, new Error("database unavailable"));

    const result = await retryAllFailed();

    expect(result).toEqual({ success: false, error: "Failed to fetch emails: database unavailable" });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("retries eligible emails, skips unsupported rows, and invalidates the delivery cache", async () => {
    const retryableLog = {
      id: "email-1",
      status: "failed",
      template_id: "application_status_invite",
      template_variables: { firstName: "Alex" },
      recipient_email: "alex@example.com",
      user_id: "member-1",
      email_type: "application_status_invite",
    };
    const unsupportedLog = {
      id: "email-2",
      status: "failed",
      template_id: null,
      template_variables: {},
      recipient_email: "missing-template@example.com",
      user_id: "member-2",
      email_type: "application_status_invite",
    };
    const permanentFailureLog = {
      id: "email-3",
      status: "failed",
      template_id: "application_status_invite",
      template_variables: { firstName: "Pat" },
      recipient_email: "bad@example.com",
      user_id: "member-3",
      email_type: "application_status_invite",
      error: "Resend 422: invalid recipient",
    };
    mockRetryAllQuery([retryableLog, unsupportedLog, permanentFailureLog]);
    mockIsRetryable.mockImplementation((templateId) => templateId === "application_status_invite");

    const result = await retryAllFailed();

    expect(result).toEqual({ success: true, data: { retried: 1, skipped: 2 } });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alex@example.com",
        subject: "Retry subject",
        memberId: "member-1",
      }),
    );
    expect(mockSendEmail).not.toHaveBeenCalledWith(expect.objectContaining({ to: "bad@example.com" }));
    expect(mockInvalidateAdminEmailDelivery).toHaveBeenCalled();
  });
});

describe("dismissQueuedEmail behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockRequireProfileRole.mockResolvedValue("admin");
  });

  it("dismisses queued email and invalidates cache", async () => {
    const secondEq = vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ error: null, data: [{ id: "email-1" }] }),
    });
    const firstEq = vi.fn().mockReturnValue({ eq: secondEq });

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          update: vi.fn().mockReturnValue({ eq: firstEq }),
        };
      }
      return {};
    });

    const result = await dismissQueuedEmail("email-1");
    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInvalidateAdminEmailDelivery).toHaveBeenCalled();
  });

  it("returns error when no queued row is updated", async () => {
    const secondEq = vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ error: null, data: [] }),
    });
    const firstEq = vi.fn().mockReturnValue({ eq: secondEq });

    mockFrom.mockImplementation((table: string) => {
      if (table === "email_logs") {
        return {
          update: vi.fn().mockReturnValue({ eq: firstEq }),
        };
      }
      return {};
    });

    const result = await dismissQueuedEmail("email-1");
    expect(result).toEqual({ success: false, error: "Email not found or no longer in queued state" });
  });
});
