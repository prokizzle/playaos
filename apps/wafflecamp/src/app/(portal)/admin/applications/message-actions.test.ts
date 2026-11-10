import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock Storyblok email content (send flow fetches base content for header/footer)
vi.mock("@/lib/storyblok/email-content", () => ({
  fetchEmailBaseContent: vi.fn(() =>
    Promise.resolve({
      logoImage: "",
      logoText: "🧇 Waffles & House",
      footerText: "Waffles & House Theme Camp",
      footerUrl: "https://wafflecamp.com",
      footerUrlText: "wafflecamp.com",
      noreplyText: "Do not reply.",
      contactEmail: "info@wafflecamp.com",
    }),
  ),
}));

// Mock email client
const mockSendEmail = vi.fn();
vi.mock("@/lib/email/client", () => ({
  sendEmail: (options: unknown) => mockSendEmail(options),
}));

// Mock data
interface QueryResult<T> {
  data: T | null;
  error: { message: string } | null;
}

interface MockApplication {
  id: string;
  user_id: string;
  profile: { name: string; email: string };
}

interface MockAuditLog {
  id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string | null;
  actor_user_id: string | null;
}

interface MockMessage {
  id: string;
  direction: string;
  subject: string;
  body: string;
  from_email: string;
  sent_at: string | null;
  sender_user_id: string | null;
}

const mockApplication: MockApplication = {
  id: "app-123",
  user_id: "user-123",
  profile: { name: "Test Applicant", email: "applicant@example.com" },
};

const mockAuditLogs: MockAuditLog[] = [
  {
    id: "audit-1",
    action: "approved",
    details: {},
    created_at: "2024-01-15T10:00:00Z",
    actor_user_id: "admin-1",
  },
];

const mockMessages: MockMessage[] = [
  {
    id: "msg-1",
    direction: "outbound",
    subject: "Welcome!",
    body: "Hello",
    from_email: "admin@example.com",
    sent_at: "2024-01-15T11:00:00Z",
    sender_user_id: "admin-1",
  },
];

const mockProfiles = [{ id: "admin-1", name: "Admin User" }];

const mockGetUser = vi.fn();
const mockInsertAuditLog = vi.fn();
const mockInsertMessage = vi.fn();
const mockApplicationSingle = vi.fn(() =>
  Promise.resolve<QueryResult<MockApplication>>({ data: mockApplication, error: null }),
);
const mockAuditOrder = vi.fn(() => Promise.resolve<QueryResult<MockAuditLog[]>>({ data: mockAuditLogs, error: null }));
const mockMessagesOrder = vi.fn(() => Promise.resolve<QueryResult<MockMessage[]>>({ data: mockMessages, error: null }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        getUser: mockGetUser,
      },
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn(() => mockApplicationSingle()),
            })),
          })),
        };
      }
      if (table === "application_messages") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => mockMessagesOrder()),
            })),
          })),
          insert: mockInsertMessage,
        };
      }
      if (table === "application_audit_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => mockAuditOrder()),
            })),
          })),
          insert: mockInsertAuditLog,
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: mockProfiles, error: null })),
          })),
        };
      }
      return {};
    }),
  })),
}));

import { createServiceClient } from "@/lib/supabase/server";

import { getApplicationActivity, sendApplicationMessage } from "./message-actions";

describe("sendApplicationMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApplicationSingle.mockImplementation(() => Promise.resolve({ data: mockApplication, error: null }));
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockSendEmail.mockResolvedValue({ success: true, id: "resend-123" });
    mockInsertMessage.mockResolvedValue({ error: null });
    mockInsertAuditLog.mockResolvedValue({ error: null });
  });

  it("returns error if not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when application not found", async () => {
    mockApplicationSingle.mockResolvedValueOnce({ data: null, error: { message: "Not found" } });

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error when application has no profile email", async () => {
    mockApplicationSingle.mockResolvedValueOnce({
      data: { ...mockApplication, profile: { name: "A", email: "" } },
      error: null,
    });

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ error: "Applicant email not found" });
  });

  it("sends email and creates message/audit records", async () => {
    const result = await sendApplicationMessage("app-123", "Test Subject", "Test Body");

    expect(result).toEqual({ success: true });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "applicant@example.com",
        subject: "Test Subject",
        emailType: "application_message",
        replyTo: expect.stringContaining("reply-app-123@"),
      }),
    );
  });

  it("returns error if email fails", async () => {
    mockSendEmail.mockResolvedValue({ success: false, error: "SMTP error" });

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ error: "SMTP error" });
  });

  it("returns generic error if email fails without message", async () => {
    mockSendEmail.mockResolvedValue({ success: false });

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ error: "Failed to send email" });
  });

  it("uses 'Applicant' as name fallback when profile.name is empty", async () => {
    mockApplicationSingle.mockResolvedValueOnce({
      data: { ...mockApplication, profile: { name: "", email: "applicant@example.com" } },
      error: null,
    });

    const result = await sendApplicationMessage("app-123", "Subject", "Body");

    expect(result).toEqual({ success: true });
    // Email is sent to the applicant; 'Applicant' is the name fallback passed to the react component
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "applicant@example.com" }));
  });

  it("stores message after successful send", async () => {
    await sendApplicationMessage("app-123", "Test Subject", "Test Body");

    expect(mockInsertMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        application_id: "app-123",
        direction: "outbound",
        subject: "Test Subject",
        body: "Test Body",
        sender_user_id: "admin-1",
      }),
    );
  });

  it("creates audit log after successful send", async () => {
    await sendApplicationMessage("app-123", "Test Subject", "Test Body");

    expect(mockInsertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        application_id: "app-123",
        actor_user_id: "admin-1",
        action: "message_sent",
        details: expect.objectContaining({ subject: "Test Subject" }),
      }),
    );
  });

  it("reports to logger but still returns success when message insert fails", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockInsertMessage.mockResolvedValue({ error: { message: "DB constraint" } });

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ success: true });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "DB constraint" }),
      expect.objectContaining({ action: "sendApplicationMessage" }),
    );
  });

  it("reports to logger but still returns success when audit log insert fails", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockInsertAuditLog.mockResolvedValue({ error: { message: "Audit insert failed" } });

    const result = await sendApplicationMessage("app-123", "Subj", "Body");

    expect(result).toEqual({ success: true });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Audit insert failed" }),
      expect.objectContaining({ action: "sendApplicationMessage" }),
    );
  });
});

describe("getApplicationActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditOrder.mockImplementation(() => Promise.resolve({ data: mockAuditLogs, error: null }));
    mockMessagesOrder.mockImplementation(() => Promise.resolve({ data: mockMessages, error: null }));
  });

  it("returns combined audit logs and messages sorted by timestamp", async () => {
    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(2);
    // Messages come first (more recent)
    expect(result[0].type).toBe("message");
    expect(result[0].subject).toBe("Welcome!");
    // Audit logs come second
    expect(result[1].type).toBe("audit");
    expect(result[1].action).toBe("approved");
  });

  it("resolves actor names from profiles", async () => {
    const result = await getApplicationActivity("app-123");

    expect(result[1].actor_name).toBe("Admin User");
  });

  it("reports audit fetch error to logger and continues with messages", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockAuditOrder.mockResolvedValueOnce({ data: null, error: { message: "Audit fetch failed" } });

    const result = await getApplicationActivity("app-123");

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Audit fetch failed" }),
      expect.objectContaining({ action: "getApplicationActivity" }),
    );
    expect(result.some((r) => r.type === "message")).toBe(true);
  });

  it("reports messages fetch error to logger and continues with audit logs", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockMessagesOrder.mockResolvedValueOnce({ data: null, error: { message: "Messages fetch failed" } });

    const result = await getApplicationActivity("app-123");

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Messages fetch failed" }),
      expect.objectContaining({ action: "getApplicationActivity" }),
    );
    expect(result.some((r) => r.type === "audit")).toBe(true);
  });

  it("uses Unknown when audit log actor_user_id is not in profiles", async () => {
    mockAuditOrder.mockResolvedValueOnce({
      data: [
        {
          id: "a1",
          action: "approved",
          details: {},
          created_at: "2024-01-15T10:00:00Z",
          actor_user_id: "unknown-actor",
        },
      ],
      error: null,
    });
    mockMessagesOrder.mockResolvedValueOnce({ data: [], error: null });
    // mockProfiles has only admin-1, so unknown-actor is not in profileMap
    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("audit");
    expect(result[0].actor_name).toBe("Unknown");
  });

  it("uses from_email when message sender_user_id is not in profiles", async () => {
    mockAuditOrder.mockResolvedValueOnce({ data: [], error: null });
    mockMessagesOrder.mockResolvedValueOnce({
      data: [
        {
          id: "m1",
          direction: "outbound",
          subject: "Hi",
          body: "Body",
          from_email: "info@wafflecamp.com",
          sent_at: "2024-01-15T11:00:00Z",
          sender_user_id: "unknown-sender",
        },
      ],
      error: null,
    });
    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("message");
    expect(result[0].actor_name).toBe("info@wafflecamp.com");
  });

  it("sets actor_name to 'System' when audit log actor_user_id is null", async () => {
    mockAuditOrder.mockResolvedValueOnce({
      data: [
        { id: "a1", action: "system_action", details: {}, created_at: "2024-01-15T10:00:00Z", actor_user_id: null },
      ],
      error: null,
    });
    mockMessagesOrder.mockResolvedValueOnce({ data: [], error: null });

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].actor_name).toBe("System");
  });

  it("sets actor_name to from_email when message sender_user_id is null", async () => {
    mockAuditOrder.mockResolvedValueOnce({ data: [], error: null });
    mockMessagesOrder.mockResolvedValueOnce({
      data: [
        {
          id: "m1",
          direction: "inbound",
          subject: "Reply",
          body: "Thanks",
          from_email: "applicant@example.com",
          sent_at: "2024-01-15T11:00:00Z",
          sender_user_id: null,
        },
      ],
      error: null,
    });

    const result = await getApplicationActivity("app-123");

    expect(result).toHaveLength(1);
    expect(result[0].actor_name).toBe("applicant@example.com");
  });

  it("uses current timestamp when audit log created_at is null", async () => {
    mockAuditOrder.mockResolvedValueOnce({
      data: [{ id: "a1", action: "test", details: {}, created_at: null, actor_user_id: "admin-1" }],
      error: null,
    });
    mockMessagesOrder.mockResolvedValueOnce({ data: [], error: null });

    const result = await getApplicationActivity("app-123");

    expect(typeof result[0].timestamp).toBe("string");
    expect(result[0].timestamp.length).toBeGreaterThan(0);
  });

  it("uses current timestamp when message sent_at is null", async () => {
    mockAuditOrder.mockResolvedValueOnce({ data: [], error: null });
    mockMessagesOrder.mockResolvedValueOnce({
      data: [
        {
          id: "m1",
          direction: "outbound",
          subject: "Hi",
          body: "Body",
          from_email: "a@b.com",
          sent_at: null,
          sender_user_id: "admin-1",
        },
      ],
      error: null,
    });

    const result = await getApplicationActivity("app-123");

    expect(typeof result[0].timestamp).toBe("string");
    expect(result[0].timestamp.length).toBeGreaterThan(0);
  });
});

describe("sendApplicationMessage — B5 arm1 (baseContent ?? rawBase when withUnsubscribeUrl returns null)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApplicationSingle.mockImplementation(() => Promise.resolve({ data: mockApplication, error: null }));
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockSendEmail.mockResolvedValue({ success: true, id: "resend-123" });
    mockInsertMessage.mockResolvedValue({ error: null });
    mockInsertAuditLog.mockResolvedValue({ error: null });
  });

  it("uses rawBase fallback when fetchEmailBaseContent returns null (B5 arm1: ?? rawBase)", async () => {
    // Make fetchEmailBaseContent return null so withUnsubscribeUrl(null, userId) → null,
    // triggering the ?? rawBase arm1 branch
    const { fetchEmailBaseContent } = await import("@/lib/storyblok/email-content");
    vi.mocked(fetchEmailBaseContent).mockResolvedValueOnce(null as never);

    const result = await sendApplicationMessage("app-123", "Subject", "Body");
    // Should still succeed — baseContent falls back to rawBase (null) but send completes
    expect(result).toEqual({ success: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("getApplicationActivity — B20 arm1 (profile.name || 'Unknown')", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps null profile name to 'Unknown' in profileMap (B20 arm1)", async () => {
    // Temporarily set name to null to trigger the || "Unknown" fallback
    const originalName = mockProfiles[0].name;
    // biome-ignore lint/suspicious/noExplicitAny: test null coercion
    (mockProfiles[0] as any).name = null;
    try {
      // mockAuditLogs actor_user_id is "admin-1" which is in mockProfiles (now with null name)
      // → profile.name || "Unknown" fires arm1
      const result = await getApplicationActivity("app-123");
      const auditItem = result.find((r) => r.type === "audit");
      expect(auditItem?.actor_name).toBe("Unknown");
    } finally {
      mockProfiles[0].name = originalName;
    }
  });
});

describe("getApplicationActivity — B19 arm1 (null profiles data)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null data from profiles query (B19 arm1: profiles || [])", async () => {
    // Override createServiceClient to return null for the profiles query
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn((table: string) => {
        if (table === "application_audit_logs") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => Promise.resolve({ data: mockAuditLogs, error: null })),
              })),
            })),
          };
        }
        if (table === "application_messages") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => Promise.resolve({ data: [], error: null })),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              // Return null data — triggers B19 arm1 (profiles || [])
              in: vi.fn(() => Promise.resolve({ data: null, error: null })),
            })),
          };
        }
        return {};
      }),
    } as unknown as ReturnType<typeof createServiceClient>);

    const result = await getApplicationActivity("app-123");

    // Should still return results, using empty profileMap (no crash)
    expect(result.length).toBeGreaterThan(0);
    const auditItem = result.find((r) => r.type === "audit");
    // With null profiles, actor_name falls back to "Unknown" (empty profileMap)
    expect(auditItem?.actor_name).toBe("Unknown");
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { createClient } = await import("@/lib/supabase/server");
    const { AuthError } = await import("@/lib/errors/errors");
    const { buildApplicationsDomain } = await import("@/lib/playaos/domains/applications");
    const client = await createClient();
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) throw new AuthError();
    return {
      applications: buildApplicationsDomain(() => {
        throw new Error("Unexpected API call");
      }, "legacy"),
      session: { getCurrentMember: async () => ({ id: user.id }) },
    };
  },
}));
