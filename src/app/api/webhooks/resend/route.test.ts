import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock sendEmail
const mockSendEmail = vi.fn().mockResolvedValue({ success: true, id: "sent-1" });
vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

// Mock Sanity email content
vi.mock("@/lib/email/email-content", () => ({
  fetchEmailBaseContent: vi.fn(() =>
    Promise.resolve({
      logoImage: "",
      logoText: "Camp",
      footerText: "",
      footerUrl: "",
      footerUrlText: "",
      noreplyText: "",
      contactEmail: "",
    }),
  ),
}));

// Mock the email template
vi.mock("@/lib/email/templates/interview-reply-forward", () => ({
  InterviewReplyForwardEmail: vi.fn(({ fromEmail, messageBody, subject }) => ({
    type: "InterviewReplyForwardEmail",
    props: { fromEmail, messageBody, subject },
  })),
}));

// Mock Clerk default org ID
vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("org-1"),
}));

// Mock environment
vi.stubEnv("RESEND_WEBHOOK_SECRET", "test-secret");

// --- Drizzle mocks ---

// Track all db.insert() calls by order
const _mockDbInsert = vi.fn();
// Specific named mocks for assertions
const mockWebhookLogInsertValues = vi.fn();
const mockMessageInsertValues = vi.fn();
const mockAuditLogInsertValues = vi.fn();

// Named per-operation mocks for updates
const mockWebhookLogUpdateSet = vi.fn();
const mockEmailBroadcastUpdateSet = vi.fn();
const mockEmailLogsUpdateSet = vi.fn();

// Track timestamp-field update calls to distinguish broadcast recipients from email_logs
let timestampUpdateCallCount = 0;

// Query mocks
const mockFindFirstApplicationExistence = vi.fn();
const mockFindFirstApplicationInterviewer = vi.fn();
const mockFindFirstInterviewer = vi.fn();
const mockFindFirstProfile = vi.fn();

// Track which application query call we're on (reset in beforeEach)
let appFindFirstCallCount = 0;
// Track which insert call we're on (reset in beforeEach)
let insertCallCount = 0;

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      applications: {
        findFirst: (...args: unknown[]) => {
          appFindFirstCallCount++;
          if (appFindFirstCallCount % 2 === 1) {
            return mockFindFirstApplicationExistence(...args);
          }
          return mockFindFirstApplicationInterviewer(...args);
        },
      },
      interviewers: { findFirst: (...args: unknown[]) => mockFindFirstInterviewer(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    insert: (_table: unknown) => {
      insertCallCount++;
      const currentInsert = insertCallCount;
      return {
        values: (data: unknown) => {
          if (currentInsert === 1) {
            // First insert: webhookLogs
            return {
              returning: (_cols: unknown) => mockWebhookLogInsertValues(data),
            };
          }
          if (currentInsert === 2) {
            // Second insert: applicationMessages
            return mockMessageInsertValues(data);
          }
          if (currentInsert === 3) {
            // Third insert: applicationAuditLogs
            return mockAuditLogInsertValues(data);
          }
          return Promise.resolve(undefined);
        },
      };
    },
    update: (_table: unknown) => ({
      set: (data: unknown) => ({
        where: (_cond: unknown) => {
          // Discriminate by which fields are being set
          const d = data as Record<string, unknown>;
          if ("processingStatus" in d) {
            return mockWebhookLogUpdateSet(d);
          }
          if ("deliveredAt" in d || "openedAt" in d || "clickedAt" in d || "bouncedAt" in d) {
            timestampUpdateCallCount++;
            if (timestampUpdateCallCount === 1) {
              return mockEmailBroadcastUpdateSet(d);
            }
            return mockEmailLogsUpdateSet(d);
          }
          return mockEmailLogsUpdateSet(d);
        },
      }),
    }),
  },
}));

import { POST } from "./route";

// Helper to create valid signature
function createValidSignature(payload: string, secret: string): string {
  const sig = createHmac("sha256", secret).update(payload).digest("base64");
  return `v1,${sig}`;
}

function createRequest(body: object, signature?: string): NextRequest {
  return new NextRequest("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: JSON.stringify(body),
    headers: signature ? { "svix-signature": signature } : {},
  });
}

function createSignedRequest(body: object): NextRequest {
  const payload = JSON.stringify(body);
  const signature = createValidSignature(payload, "test-secret");
  return new NextRequest("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers: { "svix-signature": signature },
  });
}

/** Standard inbound email payload for reuse */
function createInboundPayload(overrides?: { subject?: string; text?: string; html?: string }) {
  return {
    type: "email.received",
    data: {
      email_id: "email-123",
      from: "applicant@example.com",
      to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
      subject: "Re: Application",
      text: "Hello",
      ...overrides,
    },
  };
}

describe("POST /api/webhooks/resend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appFindFirstCallCount = 0;
    insertCallCount = 0;
    timestampUpdateCallCount = 0;

    // Default webhook log insert returns a log ID
    mockWebhookLogInsertValues.mockResolvedValue([{ id: "log-1" }]);

    // Default: application exists
    mockFindFirstApplicationExistence.mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440000",
      userId: "user-123",
    });

    // Default: no assigned interviewer
    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: null });

    mockFindFirstInterviewer.mockResolvedValue(null);
    mockFindFirstProfile.mockResolvedValue(null);

    // Default: inserts succeed
    mockMessageInsertValues.mockResolvedValue(undefined);
    mockAuditLogInsertValues.mockResolvedValue(undefined);

    // Default: updates succeed
    mockWebhookLogUpdateSet.mockResolvedValue(undefined);
    mockEmailBroadcastUpdateSet.mockResolvedValue(undefined);
    mockEmailLogsUpdateSet.mockResolvedValue(undefined);

    mockSendEmail.mockResolvedValue({ success: true, id: "sent-1" });
  });

  it("returns 500 when RESEND_WEBHOOK_SECRET is not set", async () => {
    const { vi } = await import("vitest");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    const req = createRequest({ type: "email.received" });
    const res = await POST(req);
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "test-secret");

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Server misconfigured");
  });

  it("rejects requests without signature", async () => {
    const req = createRequest({ type: "email.received" });
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  it("rejects signature with wrong format (single part)", async () => {
    const req = createRequest({ type: "email.received" }, "invalid-no-comma");
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  it("rejects signature with empty payload part", async () => {
    const req = createRequest({ type: "email.received" }, "v1,");
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  it("ignores non-email.received events (fails signature check)", async () => {
    // Provide a dummy signature to pass basic check — will fail HMAC
    const payload = { type: "email.sent" };
    const req = createRequest(payload, "v1,dummysig");
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("extracts application ID from reply address pattern", () => {
    const toAddresses = ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"];
    const replyPattern = /^reply-([0-9a-f-]{36})@/i;
    const match = toAddresses[0].match(replyPattern);

    expect(match).not.toBeNull();
    expect(match?.[1]).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("returns error for invalid reply address with valid signature", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "someone@example.com",
        to: ["support@example.com"],
        subject: "Hello",
        text: "Hi",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("Invalid reply address");
  });

  it("successfully processes valid inbound email", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Your application",
        text: "Thanks for reaching out!",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.applicationId).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("stores message with correct data (camelCase Drizzle fields)", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application status",
        text: "Thank you for the update!",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockMessageInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: "550e8400-e29b-41d4-a716-446655440000",
        direction: "inbound",
        fromEmail: "applicant@example.com",
        toEmail: "reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com",
        subject: "Re: Application status",
        body: "Thank you for the update!",
        resendId: "email-123",
      }),
    );
  });

  it("creates audit log entry (camelCase Drizzle fields)", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Reply subject",
        text: "Body text",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockAuditLogInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: "550e8400-e29b-41d4-a716-446655440000",
        action: "message_received",
        details: { from: "applicant@example.com", subject: "Reply subject" },
      }),
    );
  });

  it("returns 404 when application not found", async () => {
    mockFindFirstApplicationExistence.mockResolvedValue(null);

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application",
        text: "Hello",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toBe("Application not found");
  });

  it("ignores non-email.received events with valid signature", async () => {
    const payload = { type: "email.sent", data: {} };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(false);
  });

  it("processes email.delivered tracking event with broadcast_id tag", async () => {
    const payload = {
      type: "email.delivered",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-123" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.delivered");
  });

  it("uses html body when text is not provided", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application",
        html: "<p>HTML content</p>",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockMessageInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "<p>HTML content</p>",
      }),
    );
  });

  it("uses default subject when not provided", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        text: "No subject email",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockMessageInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "(No subject)",
      }),
    );
  });

  it("returns 500 and updates webhook log as failed when processing throws", async () => {
    // The interviewer query is NOT wrapped in an inner try-catch, so rejecting it triggers the outer catch
    mockFindFirstApplicationInterviewer.mockRejectedValueOnce(new Error("DB query failed"));

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application",
        text: "Hello",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toContain("DB query failed");
    expect(mockWebhookLogUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ processingStatus: "failed" }));
  });

  it("returns generic message when thrown value is not an Error", async () => {
    // Throwing a non-Error value from the interviewer query triggers the outer catch
    mockFindFirstApplicationInterviewer.mockRejectedValueOnce("string error");

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application",
        text: "Hello",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Processing failed");
  });

  it("handles tracking event without broadcast_id tag", async () => {
    const payload = {
      type: "email.delivered",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "some_other_tag", value: "value" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.delivered");
  });

  it("handles tracking event with empty to array", async () => {
    const payload = {
      type: "email.opened",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: [] as string[],
        tags: [{ name: "broadcast_id", value: "broadcast-123" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.opened");
  });

  it("forwards inbound email to assigned interviewer", async () => {
    const { InterviewReplyForwardEmail: _InterviewReplyForwardEmail } = await import(
      "@/lib/email/templates/interview-reply-forward"
    );

    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: "interviewer-1" });
    mockFindFirstInterviewer.mockResolvedValue({ userId: "user-interviewer-1" });
    mockFindFirstProfile.mockResolvedValue({ email: "interviewer@example.com" });

    const payload = createInboundPayload({ subject: "Re: Interview", text: "My reply to interviewer" });
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);

    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "interviewer@example.com",
        subject: "Fwd: Re: Interview",
        emailType: "interview_reply_forward",
      }),
    );
  });

  it("does not forward when no interviewer is assigned", async () => {
    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: null });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockFindFirstInterviewer).not.toHaveBeenCalled();
  });

  it("does not forward when interviewer record is not found", async () => {
    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: "interviewer-missing" });
    mockFindFirstInterviewer.mockResolvedValue(null);

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockFindFirstProfile).not.toHaveBeenCalled();
  });

  it("does not forward when interviewer profile has no email", async () => {
    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: "interviewer-1" });
    mockFindFirstInterviewer.mockResolvedValue({ userId: "user-interviewer-1" });
    mockFindFirstProfile.mockResolvedValue({ email: null });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("processes email.opened tracking event", async () => {
    const payload = {
      type: "email.opened",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-123" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.opened");
  });

  it("processes email.clicked tracking event", async () => {
    const payload = {
      type: "email.clicked",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-456" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.clicked");
  });

  it("forwards with default subject and html body when text is absent", async () => {
    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: "interviewer-1" });
    mockFindFirstInterviewer.mockResolvedValue({ userId: "user-interviewer-1" });
    mockFindFirstProfile.mockResolvedValue({ email: "interviewer@example.com" });

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        // No text, no html, no subject
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "interviewer@example.com",
        subject: "Fwd: Interview Reply",
        emailType: "interview_reply_forward",
      }),
    );
  });

  it("processes email.complained tracking event (maps to bouncedAt)", async () => {
    const payload = {
      type: "email.complained",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-789" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.complained");
    expect(mockEmailBroadcastUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ bouncedAt: expect.any(String) }),
    );
  });

  it("processes email.bounced tracking event", async () => {
    const payload = {
      type: "email.bounced",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-bounce" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.bounced");
    expect(mockEmailBroadcastUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ bouncedAt: expect.any(String) }),
    );
    // email.bounced should NOT update email_logs (only opened/clicked do)
    expect(mockEmailLogsUpdateSet).not.toHaveBeenCalled();
  });

  it("updates email_logs for email.opened with broadcastId", async () => {
    const payload = {
      type: "email.opened",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-open" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    // Should update both broadcast recipients AND email_logs
    expect(mockEmailBroadcastUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ openedAt: expect.any(String) }));
    expect(mockEmailLogsUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ openedAt: expect.any(String) }));
  });

  it("updates email_logs for email.clicked with broadcastId", async () => {
    const payload = {
      type: "email.clicked",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-click" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockEmailBroadcastUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ clickedAt: expect.any(String) }),
    );
    expect(mockEmailLogsUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ clickedAt: expect.any(String) }));
  });

  it("skips broadcast recipient update when broadcastId is missing", async () => {
    const payload = {
      type: "email.delivered",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        // no tags at all
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockEmailBroadcastUpdateSet).not.toHaveBeenCalled();
    expect(mockEmailLogsUpdateSet).not.toHaveBeenCalled();
  });

  it("skips email_logs update for email.opened when broadcastId is missing", async () => {
    const payload = {
      type: "email.opened",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        // no tags — broadcastId is undefined
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockEmailBroadcastUpdateSet).not.toHaveBeenCalled();
    expect(mockEmailLogsUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null in tracking event path", async () => {
    // Make the webhook log insert return empty array so webhookLogId is null
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);

    const payload = {
      type: "email.delivered",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-123" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    // Should not attempt to update webhook log when ID is null
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null for non-email.received event", async () => {
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);

    const payload = { type: "some.unknown.event", data: {} };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(false);
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null for invalid reply address", async () => {
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "someone@example.com",
        to: ["support@example.com"],
        subject: "Hello",
        text: "Hi",
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null for application not found", async () => {
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);
    mockFindFirstApplicationExistence.mockResolvedValue(null);

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(404);
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null in success path for inbound email", async () => {
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("handles webhookLogId being null in error path", async () => {
    mockWebhookLogInsertValues.mockResolvedValueOnce([]);
    mockFindFirstApplicationInterviewer.mockRejectedValueOnce(new Error("DB error"));

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(500);
    expect(mockWebhookLogUpdateSet).not.toHaveBeenCalled();
  });

  it("continues processing when webhook log insert throws", async () => {
    mockWebhookLogInsertValues.mockRejectedValueOnce(new Error("Insert failed"));

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    // Should still process the email despite webhook log failure
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
  });

  it("logs error when sendEmail fails for interview forward", async () => {
    const { logError: mockLogError } = await import("@playa-os/portal-infra/errors/logger");

    mockFindFirstApplicationInterviewer.mockResolvedValue({ assignedInterviewerId: "interviewer-1" });
    mockFindFirstInterviewer.mockResolvedValue({ userId: "user-interviewer-1" });
    mockFindFirstProfile.mockResolvedValue({ email: "interviewer@example.com" });
    mockSendEmail.mockResolvedValueOnce({ success: false, error: "Send failed" });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to forward interview reply to interviewer",
      expect.objectContaining({ action: "webhook:resend" }),
    );
  });

  it("stores empty body when neither text nor html is provided in inbound email", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"],
        subject: "Re: Application",
        // no text, no html
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockMessageInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "",
      }),
    );
  });

  it("handles recipient update error gracefully for tracking events", async () => {
    mockEmailBroadcastUpdateSet.mockRejectedValueOnce(new Error("DB update failed"));

    const payload = {
      type: "email.delivered",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-err" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    // Should still return 200 (error is caught internally)
    expect(res.status).toBe(200);
  });

  it("handles email_logs update error gracefully for opened event", async () => {
    mockEmailLogsUpdateSet.mockRejectedValueOnce(new Error("DB log update failed"));

    const payload = {
      type: "email.opened",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-1",
        to: ["recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "broadcast-open-err" }],
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
  });
});

describe("extractApplicationId helper", () => {
  it("extracts UUID from reply-{uuid}@ format", () => {
    const toAddresses = ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.example.com"];
    const replyPattern = /^reply-([0-9a-f-]{36})@/i;

    for (const addr of toAddresses) {
      const match = addr.match(replyPattern);
      if (match) {
        expect(match[1]).toBe("550e8400-e29b-41d4-a716-446655440000");
      }
    }
  });

  it("returns null for non-reply addresses", () => {
    const toAddresses = ["support@example.com", "admin@example.com"];
    const replyPattern = /^reply-([0-9a-f-]{36})@/i;

    let found: string | null = null;
    for (const addr of toAddresses) {
      const match = addr.match(replyPattern);
      if (match) {
        found = match[1];
      }
    }
    expect(found).toBeNull();
  });
});
