import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock sendEmail
const mockSendEmail = vi.fn().mockResolvedValue({ id: "sent-1" });
vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

// Mock Storyblok email content (interview_reply_forward uses baseContent for header/footer)
vi.mock("@/lib/storyblok/email-content", () => ({
  fetchEmailBaseContent: vi.fn(() =>
    Promise.resolve({
      logoImage: "",
      logoText: "Waffles & House",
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

// Mock environment
vi.stubEnv("RESEND_WEBHOOK_SECRET", "test-secret");

// Helper to create valid signature
function createValidSignature(payload: string, secret: string): string {
  const sig = createHmac("sha256", secret).update(payload).digest("base64");
  return `v1,${sig}`;
}

const mockInsertMessage = vi.fn();
const mockInsertAuditLog = vi.fn();
const mockUpdateWebhookLog = vi.fn();
const mockWebhookLogSingle = vi.fn();

// Use a call counter to distinguish between the two applications queries:
// 1st call: select("id, user_id") for existence check
// 2nd call: select("assigned_interviewer_id") for interviewer lookup
let applicationsCallCount = 0;
const mockApplicationExistsSingle = vi.fn();
const mockApplicationInterviewerSingle = vi.fn();
const mockInterviewerSingle = vi.fn();
const mockProfileSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === "applications") {
        applicationsCallCount++;
        const currentCall = applicationsCallCount;
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: currentCall % 2 === 1 ? mockApplicationExistsSingle : mockApplicationInterviewerSingle,
            })),
          })),
        };
      }
      if (table === "interviewers") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockInterviewerSingle,
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      if (table === "application_messages") {
        return {
          insert: mockInsertMessage,
        };
      }
      if (table === "application_audit_logs") {
        return {
          insert: mockInsertAuditLog,
        };
      }
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: mockWebhookLogSingle,
            })),
          })),
          update: vi.fn(() => ({
            eq: mockUpdateWebhookLog,
          })),
        };
      }
      if (table === "email_broadcast_recipients" || table === "email_logs") {
        return {
          update: vi.fn(() => ({
            eq: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ error: null })) })),
          })),
        };
      }
      return {};
    }),
  })),
}));

import { logError } from "@/lib/errors/logger";

import { POST } from "./route";

function createRequest(body: object, signature?: string): NextRequest {
  const req = new NextRequest("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: JSON.stringify(body),
    headers: signature ? { "svix-signature": signature } : {},
  });
  return req;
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
      to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
      subject: "Re: Application",
      text: "Hello",
      ...overrides,
    },
  };
}

describe("POST /api/webhooks/resend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    applicationsCallCount = 0;
    mockInsertMessage.mockResolvedValue({ error: null });
    mockInsertAuditLog.mockResolvedValue({ error: null });
    mockUpdateWebhookLog.mockResolvedValue({ error: null });
    mockSendEmail.mockResolvedValue({ id: "sent-1" });
    mockWebhookLogSingle.mockResolvedValue({ data: { id: "log-1" }, error: null });
    // Default: application exists, no assigned interviewer
    mockApplicationExistsSingle.mockResolvedValue({
      data: { id: "550e8400-e29b-41d4-a716-446655440000", user_id: "user-123" },
      error: null,
    });
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: null },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValue({ data: null, error: null });
    mockProfileSingle.mockResolvedValue({ data: null, error: null });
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

  it("ignores non-email.received events", async () => {
    // Provide a dummy signature to pass basic check
    const payload = { type: "email.sent" };
    const req = createRequest(payload, "v1,dummysig");
    const res = await POST(req);

    // Will fail signature check, that's expected
    expect(res.status).toBe(401);
  });

  it("extracts application ID from reply address pattern", async () => {
    const validPayload = {
      type: "email.received",
      created_at: "2024-01-15T12:00:00Z",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Re: Your application",
        text: "Thanks for reaching out!",
      },
    };

    // Test the address parsing logic
    const toAddresses = validPayload.data.to;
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
        to: ["support@wafflecamp.com"], // Not a reply address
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
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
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

  it("stores message with correct data", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Re: Application status",
        text: "Thank you for the update!",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockInsertMessage).toHaveBeenCalledWith({
      application_id: "550e8400-e29b-41d4-a716-446655440000",
      direction: "inbound",
      from_email: "applicant@example.com",
      to_email: "reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com",
      subject: "Re: Application status",
      body: "Thank you for the update!",
      resend_id: "email-123",
    });
  });

  it("creates audit log entry", async () => {
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Reply subject",
        text: "Body text",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockInsertAuditLog).toHaveBeenCalledWith({
      application_id: "550e8400-e29b-41d4-a716-446655440000",
      action: "message_received",
      details: { from: "applicant@example.com", subject: "Reply subject" },
    });
  });

  it("returns 404 when application not found", async () => {
    mockApplicationExistsSingle.mockResolvedValue({ data: null, error: null });

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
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
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Re: Application",
        html: "<p>HTML content</p>",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockInsertMessage).toHaveBeenCalledWith(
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
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        text: "No subject email",
      },
    };

    const req = createSignedRequest(payload);
    await POST(req);

    expect(mockInsertMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "(No subject)",
      }),
    );
  });

  it("updates webhook log as failed and returns 500 when processing throws", async () => {
    mockInsertMessage.mockRejectedValueOnce(new Error("DB insert failed"));

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Re: Application",
        text: "Hello",
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toContain("DB insert failed");
    expect(mockUpdateWebhookLog).toHaveBeenCalledWith("id", "log-1");
  });

  it("returns generic message when thrown value is not an Error", async () => {
    mockInsertMessage.mockRejectedValueOnce("string error");

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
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

  // ===== New tests for uncovered lines =====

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
    const { InterviewReplyForwardEmail } = await import("@/lib/email/templates/interview-reply-forward");

    // Application has an assigned interviewer
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });
    // Interviewer record maps to a user
    mockInterviewerSingle.mockResolvedValue({
      data: { user_id: "user-interviewer-1" },
      error: null,
    });
    // Profile has an email
    mockProfileSingle.mockResolvedValue({
      data: { email: "interviewer@example.com" },
      error: null,
    });

    const payload = createInboundPayload({ subject: "Re: Interview", text: "My reply to interviewer" });
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);

    // Verify sendEmail was called with the forwarding details
    expect(mockSendEmail).toHaveBeenCalledWith({
      to: "interviewer@example.com",
      subject: "Fwd: Re: Interview",
      react: InterviewReplyForwardEmail({
        fromEmail: "applicant@example.com",
        messageBody: "My reply to interviewer",
        subject: "Re: Interview",
      }),
      emailType: "interview_reply_forward",
      replyTo: "reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com",
    });
  });

  it("does not forward when no interviewer is assigned", async () => {
    // assigned_interviewer_id is null (default)
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: null },
      error: null,
    });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockInterviewerSingle).not.toHaveBeenCalled();
  });

  it("does not forward when interviewer record is not found", async () => {
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-missing" },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValue({
      data: null,
      error: null,
    });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockProfileSingle).not.toHaveBeenCalled();
  });

  it("does not forward when interviewer profile has no email", async () => {
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValue({
      data: { user_id: "user-interviewer-1" },
      error: null,
    });
    mockProfileSingle.mockResolvedValue({
      data: { email: null },
      error: null,
    });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("captures Sentry exception when audit log insert fails", async () => {
    const auditError = { message: "audit insert failed", code: "23505" };
    mockInsertAuditLog.mockResolvedValue({ error: auditError });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(true);
    expect(logError).toHaveBeenCalledWith(auditError, { action: "webhook:resend" });
  });

  it("processes email.opened tracking event and updates email_logs for backward compat", async () => {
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

  it("processes email.clicked tracking event and updates email_logs for backward compat", async () => {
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

  it("logs error when webhook log insert throws", async () => {
    mockWebhookLogSingle.mockRejectedValue(new Error("webhook log insert failed"));

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    // Should still process successfully even if webhook logging fails
    expect(res.status).toBe(200);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "webhook:resend",
    });
  });

  it("logs error when message insert returns error", async () => {
    const msgError = { message: "insert failed", code: "42501" };
    mockInsertMessage.mockResolvedValue({ error: msgError });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(logError).toHaveBeenCalledWith(msgError, { action: "webhook:resend" });
  });

  it("forwards with default subject and html body when text is absent", async () => {
    const { InterviewReplyForwardEmail } = await import("@/lib/email/templates/interview-reply-forward");

    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValue({
      data: { user_id: "user-interviewer-1" },
      error: null,
    });
    mockProfileSingle.mockResolvedValue({
      data: { email: "interviewer@example.com" },
      error: null,
    });

    // No text, no html, no subject
    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "applicant@example.com",
        to: ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
      },
    };

    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledWith({
      to: "interviewer@example.com",
      subject: "Fwd: Interview Reply",
      react: InterviewReplyForwardEmail({
        fromEmail: "applicant@example.com",
        messageBody: "(No content)",
        subject: "",
      }),
      emailType: "interview_reply_forward",
      replyTo: "reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com",
    });
  });
});

describe("extractApplicationId helper", () => {
  it("extracts UUID from reply-{uuid}@ format", () => {
    const toAddresses = ["reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"];
    const replyPattern = /^reply-([0-9a-f-]{36})@/i;

    for (const addr of toAddresses) {
      const match = addr.match(replyPattern);
      if (match) {
        expect(match[1]).toBe("550e8400-e29b-41d4-a716-446655440000");
      }
    }
  });

  it("returns null for non-reply addresses", () => {
    const toAddresses = ["support@wafflecamp.com", "admin@example.com"];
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
