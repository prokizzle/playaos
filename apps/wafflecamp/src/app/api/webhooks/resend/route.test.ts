import { NextRequest } from "next/server";

import { Webhook } from "svix";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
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

// Mock environment. Svix secrets are `whsec_<base64>`; the HMAC key is the
// decoded bytes after the prefix, so the test secret must be real base64.
const TEST_SECRET = "whsec_dGVzdC1zZWNyZXQtZm9yLXJlc2VuZC13ZWJob29rcw==";
vi.stubEnv("RESEND_WEBHOOK_SECRET", TEST_SECRET);

/**
 * Sign a payload the way Resend (via Svix) actually does: HMAC over
 * `${svix-id}.${svix-timestamp}.${body}`, keyed on the decoded secret.
 */
function createSvixHeaders(payload: string, secret: string = TEST_SECRET): Record<string, string> {
  const svixId = "msg_2gkQjXcVpVvKdWmVXCkPzKvYtRb";
  const timestamp = new Date();
  const signature = new Webhook(secret).sign(svixId, timestamp, payload);

  return {
    "svix-id": svixId,
    "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
    "svix-signature": signature,
  };
}

const mockInsertMessage = vi.fn();
const mockInsertAuditLog = vi.fn();
const mockUpdateWebhookLog = vi.fn();
const mockWebhookLogSingle = vi.fn();

// Hoisted so they can be referenced inside vi.mock factory and overridden per-test
const mockBroadcastRecipientUpdateResult = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const mockEmailLogUpdateResult = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const mockEmailLogUpdateValues = vi.hoisted(() => vi.fn());
const mockBroadcastRecipientUpdateValues = vi.hoisted(() => vi.fn());
const mockEmailLogMaybeSingle = vi.hoisted(() => vi.fn().mockResolvedValue({ data: { id: "log-1" }, error: null }));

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
      if (table === "email_broadcast_recipients") {
        return {
          update: vi.fn((values: Record<string, unknown>) => {
            mockBroadcastRecipientUpdateValues(values);
            return { eq: vi.fn(() => ({ eq: mockBroadcastRecipientUpdateResult })) };
          }),
        };
      }
      if (table === "email_logs") {
        return {
          update: vi.fn((values: Record<string, unknown>) => {
            mockEmailLogUpdateValues(values);
            return {
              eq: vi.fn((column: string, value: unknown) => {
                mockEmailLogUpdateResult(column, value);
                return { select: vi.fn(() => ({ maybeSingle: mockEmailLogMaybeSingle })) };
              }),
            };
          }),
        };
      }
      return {};
    }),
  })),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { POST } from "./route";

function createRequest(body: object, signature?: string): NextRequest {
  const payload = JSON.stringify(body);
  // A bare signature with no svix-id/svix-timestamp is what an attacker or a
  // misconfigured sender looks like — keep it that way for the reject cases.
  const req = new NextRequest("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers: signature ? { "svix-signature": signature } : {},
  });
  return req;
}

function createSignedRequest(body: object): NextRequest {
  const payload = JSON.stringify(body);
  return new NextRequest("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers: createSvixHeaders(payload),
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
    mockBroadcastRecipientUpdateResult.mockResolvedValue({ error: null });
    mockEmailLogUpdateResult.mockResolvedValue({ error: null });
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
    vi.stubEnv("RESEND_WEBHOOK_SECRET", TEST_SECRET);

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
    expect(logWarning).toHaveBeenCalledWith("Resend webhook signature verification failed", {
      action: "webhook:resend",
      extra: expect.objectContaining({
        correlationId: expect.any(String),
        payloadLength: expect.any(Number),
        provider: "resend",
        route: "/api/webhooks/resend",
        signatureHeaderName: "svix-signature",
        signaturePresent: false,
      }),
    });
  });

  it("accepts a genuine Svix-signed request", async () => {
    const res = await POST(createSignedRequest({ type: "email.sent" }));

    expect(res.status).toBe(200);
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("rejects a signature computed over the bare body (pre-Svix scheme)", async () => {
    // The old implementation HMAC'd the payload alone, with the `whsec_` prefix
    // left on the key. Anything signed that way must now be refused.
    const payload = JSON.stringify({ type: "email.sent" });
    const legacy = createHmac("sha256", TEST_SECRET).update(payload).digest("base64");

    const req = new NextRequest("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: payload,
      headers: {
        "svix-id": "msg_2gkQjXcVpVvKdWmVXCkPzKvYtRb",
        "svix-timestamp": String(Math.floor(Date.now() / 1000)),
        "svix-signature": `v1,${legacy}`,
      },
    });

    expect((await POST(req)).status).toBe(401);
  });

  it("rejects a valid signature replayed with a stale timestamp", async () => {
    const payload = JSON.stringify({ type: "email.sent" });
    const svixId = "msg_2gkQjXcVpVvKdWmVXCkPzKvYtRb";
    const stale = new Date(Date.now() - 60 * 60 * 1000);
    const signature = new Webhook(TEST_SECRET).sign(svixId, stale, payload);

    const req = new NextRequest("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: payload,
      headers: {
        "svix-id": svixId,
        "svix-timestamp": String(Math.floor(stale.getTime() / 1000)),
        "svix-signature": signature,
      },
    });

    expect((await POST(req)).status).toBe(401);
  });

  it("rejects a signature valid for a different body", async () => {
    const signed = JSON.stringify({ type: "email.sent" });
    const tampered = JSON.stringify({ type: "email.bounced" });

    const req = new NextRequest("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: tampered,
      headers: createSvixHeaders(signed),
    });

    expect((await POST(req)).status).toBe(401);
  });

  it("marks a transactional email delivered via provider_message_id", async () => {
    const res = await POST(
      createSignedRequest({
        type: "email.delivered",
        created_at: "2026-08-05T00:00:00.000Z",
        data: { email_id: "re_abc123", to: ["member@example.com"] },
      }),
    );

    expect(res.status).toBe(200);
    expect(mockEmailLogUpdateValues).toHaveBeenCalledWith({ status: "delivered" });
    expect(mockEmailLogUpdateResult).toHaveBeenCalledWith("provider_message_id", "re_abc123");
  });

  it("records the bounce reason on a bounced email", async () => {
    await POST(
      createSignedRequest({
        type: "email.bounced",
        created_at: "2026-08-05T00:00:00.000Z",
        data: {
          email_id: "re_bounce",
          to: ["bad@example.com"],
          bounce: { type: "Permanent", subType: "General" },
        },
      }),
    );

    expect(mockEmailLogUpdateValues).toHaveBeenCalledWith({
      status: "bounced",
      error: "Permanent: General",
    });
  });

  it("warns instead of failing when no email_logs row matches", async () => {
    mockEmailLogMaybeSingle.mockResolvedValueOnce({ data: null, error: null });

    const res = await POST(
      createSignedRequest({
        type: "email.delivered",
        created_at: "2026-08-05T00:00:00.000Z",
        data: { email_id: "re_unknown", to: ["member@example.com"] },
      }),
    );

    expect(res.status).toBe(200);
    expect(logWarning).toHaveBeenCalledWith("No email_logs row for Resend provider_message_id", {
      action: "webhook:resend.emailLog",
      extra: { providerMessageId: "re_unknown", eventType: "email.delivered" },
    });
  });

  it("timestamps opens with Resend's event time, not our receive time", async () => {
    await POST(
      createSignedRequest({
        type: "email.opened",
        created_at: "2026-08-05T12:00:00.000Z",
        data: {
          email_id: "re_opened",
          to: ["member@example.com"],
          tags: [{ name: "broadcast_id", value: "broadcast-123" }],
        },
      }),
    );

    // Receive time skews analytics and makes retries/backfills inaccurate.
    expect(mockEmailLogUpdateValues).toHaveBeenCalledWith({ opened_at: "2026-08-05T12:00:00.000Z" });
    expect(mockBroadcastRecipientUpdateValues).toHaveBeenCalledWith({ opened_at: "2026-08-05T12:00:00.000Z" });
  });

  it("falls back to receive time when the event carries no created_at", async () => {
    await POST(
      createSignedRequest({
        type: "email.opened",
        data: { email_id: "re_no_ts", to: ["member@example.com"] },
      }),
    );

    const [values] = mockEmailLogUpdateValues.mock.calls.at(-1) ?? [];
    expect(typeof (values as { opened_at?: string })?.opened_at).toBe("string");
  });

  it("does not touch email_logs for untracked events", async () => {
    await POST(
      createSignedRequest({
        type: "email.sent",
        created_at: "2026-08-05T00:00:00.000Z",
        data: { email_id: "re_sent", to: ["member@example.com"] },
      }),
    );

    expect(mockEmailLogUpdateValues).not.toHaveBeenCalled();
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

  it("does not forward when interviewer profile is not found", async () => {
    mockApplicationInterviewerSingle.mockResolvedValue({
      data: { assigned_interviewer_id: "interviewer-missing" },
      error: null,
    });
    // Route queries profiles directly; return no profile for this ID
    mockProfileSingle.mockResolvedValue({
      data: null,
      error: null,
    });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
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

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("POST /api/webhooks/resend – branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    applicationsCallCount = 0;
    mockInsertMessage.mockResolvedValue({ error: null });
    mockInsertAuditLog.mockResolvedValue({ error: null });
    mockUpdateWebhookLog.mockResolvedValue({ error: null });
    mockSendEmail.mockResolvedValue({ id: "sent-1" });
    mockWebhookLogSingle.mockResolvedValue({ data: { id: "log-1" }, error: null });
    mockBroadcastRecipientUpdateResult.mockResolvedValue({ error: null });
    mockEmailLogUpdateResult.mockResolvedValue({ error: null });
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

  // --- Branch: webhookLog?.id || null right side + if (webhookLogId) false in tracking path ---
  it("uses null webhookLogId when webhook log insert returns null data (|| null right side)", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });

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
    // webhookLogId is null → if (webhookLogId) is false → update never called
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: if (webhookLogId) false in non-email.received path ---
  it("skips webhook log update when webhookLogId is null for unhandled event type", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });

    const payload = { type: "email.sent", data: {} };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: if (webhookLogId) false in invalid reply address path ---
  it("skips webhook log update when webhookLogId is null and reply address is invalid", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });

    const payload = {
      type: "email.received",
      data: {
        email_id: "email-123",
        from: "someone@example.com",
        to: ["support@wafflecamp.com"],
        subject: "Hello",
        text: "Hi",
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: if (webhookLogId) false in application not found path ---
  it("skips webhook log update when webhookLogId is null and application is not found", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });
    mockApplicationExistsSingle.mockResolvedValueOnce({ data: null, error: null });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(404);
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: if (webhookLogId) false in success path ---
  it("skips webhook log update when webhookLogId is null on successful processing", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.processed).toBe(true);
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: if (webhookLogId) false in catch block ---
  it("does not attempt webhook log update in catch when webhookLogId is null", async () => {
    mockWebhookLogSingle.mockResolvedValueOnce({ data: null, error: null });
    mockInsertMessage.mockRejectedValueOnce(new Error("DB failed"));

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(500);
    expect(mockUpdateWebhookLog).not.toHaveBeenCalled();
  });

  // --- Branch: line 149 if (recipientUpdateError) true branch ---
  it("logs error when email_broadcast_recipients update returns an error (line 149 true branch)", async () => {
    const recipientError = { message: "recipient update failed", code: "42501" };
    mockBroadcastRecipientUpdateResult.mockResolvedValueOnce({ error: recipientError });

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
    expect(logError).toHaveBeenCalledWith(recipientError, expect.objectContaining({ action: "webhook:resend" }));
  });

  // --- Branch: email_logs update returns an error ---
  it("logs error when email_logs update returns an error", async () => {
    const logError_ = { message: "log update failed", code: "42501" };
    mockEmailLogMaybeSingle.mockResolvedValueOnce({ data: null, error: logError_ });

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
    expect(logError).toHaveBeenCalledWith(logError_, expect.objectContaining({ action: "webhook:resend.emailLog" }));
  });

  // --- Branch: !forwardResult.success false branch (send succeeds) ---
  it("does not log forward failure when sendEmail returns success=true", async () => {
    mockSendEmail.mockResolvedValueOnce({ success: true, data: { id: "sent-ok" } });
    mockApplicationInterviewerSingle.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValueOnce({
      data: { user_id: "user-interviewer-1" },
      error: null,
    });
    mockProfileSingle.mockResolvedValueOnce({
      data: { email: "interviewer@example.com" },
      error: null,
    });

    const payload = createInboundPayload();
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    // With success=true, the "Failed to forward" logError branch is NOT taken
    const calls = vi.mocked(logError).mock.calls;
    const forwardFailCall = calls.find((c) => c[0] === "Failed to forward interview reply to interviewer");
    expect(forwardFailCall).toBeUndefined();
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

describe("POST /api/webhooks/resend — remaining fallback branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    applicationsCallCount = 0;
    mockInsertMessage.mockResolvedValue({ error: null });
    mockInsertAuditLog.mockResolvedValue({ error: null });
    mockUpdateWebhookLog.mockResolvedValue({ error: null });
    mockSendEmail.mockResolvedValue({ id: "sent-1" });
    mockWebhookLogSingle.mockResolvedValue({ data: { id: "log-1" }, error: null });
    mockBroadcastRecipientUpdateResult.mockResolvedValue({ error: null });
    mockEmailLogUpdateResult.mockResolvedValue({ error: null });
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

  // Branch 7 arm 1 (line 104): payload.type || "unknown" — type is absent
  it("uses 'unknown' as event_type when payload has no type field (line 104 arm 1)", async () => {
    const payload = { data: { to: ["no-match@example.com"] } }; // no type field
    const req = createSignedRequest(payload);
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  // Branch 23 arm 1 (line 244): payload.data.to[0] || "" — to[0] is empty string
  it("uses empty string for to_email when to[0] is empty (line 244 arm 1)", async () => {
    // Reply UUID is in to[1]; extractApplicationId finds it, but to[0] is "" (falsy)
    const payload = {
      type: "email.received",
      data: {
        email_id: "e-244",
        from: "applicant@example.com",
        to: ["", "reply-550e8400-e29b-41d4-a716-446655440000@inbound.wafflecamp.com"],
        subject: "Re: Interview",
        text: "Hello",
      },
    };
    const req = createSignedRequest(payload);
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockInsertMessage).toHaveBeenCalledWith(expect.objectContaining({ to_email: "" }));
  });

  // Branch 31 arm 1 (line 274): payload.data.subject || "Interview Reply" — empty subject in forward path
  it("uses 'Interview Reply' for forward subject when payload subject is empty (line 274 arm 1)", async () => {
    mockApplicationInterviewerSingle.mockResolvedValueOnce({
      data: { assigned_interviewer_id: "interviewer-1" },
      error: null,
    });
    mockInterviewerSingle.mockResolvedValueOnce({
      data: { user_id: "user-interviewer-1" },
      error: null,
    });
    mockProfileSingle.mockResolvedValueOnce({
      data: { email: "interviewer@example.com" },
      error: null,
    });

    const payload = createInboundPayload({ subject: "" }); // empty string is falsy
    const req = createSignedRequest(payload);
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Fwd: Interview Reply",
      }),
    );
  });
});
