import React from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendBulkEmails, sendEmail } from "./client";
import { getEmailProvider } from "./providers/resolve";
import { SesProvider } from "./providers/ses";
import { EmailRejectedError } from "./providers/types";

const mockReactElement = React.createElement("div", null, "Hi");
const mockReactSpan = React.createElement("span");

const { mockIsQueueEnabled, mockEnqueue } = vi.hoisted(() => ({
  mockIsQueueEnabled: vi.fn().mockReturnValue(false),
  mockEnqueue: vi.fn(),
}));

vi.mock("@playa-os/queue", () => ({
  isQueueEnabled: mockIsQueueEnabled,
  enqueue: mockEnqueue,
}));

vi.mock("react-email", () => ({
  render: vi.fn().mockResolvedValue("<html>rendered</html>"),
}));

const { mockProviderSendEmail } = vi.hoisted(() => ({
  mockProviderSendEmail: vi.fn(),
}));

vi.mock("./providers/resolve", () => ({
  getEmailProvider: vi.fn().mockResolvedValue({
    name: "resend",
    sendEmail: mockProviderSendEmail,
  }),
}));

beforeEach(() => {
  delete process.env.PLAYAOS_DEMO_MODE;
  vi.mocked(getEmailProvider).mockReset().mockResolvedValue({ name: "resend", sendEmail: mockProviderSendEmail });
});

const { mockIsSuppressed } = vi.hoisted(() => ({
  mockIsSuppressed: vi.fn().mockResolvedValue(false),
}));

vi.mock("./suppression", () => ({
  isSuppressed: (...args: unknown[]) => mockIsSuppressed(...args),
}));

const { mockInsert, mockValues } = vi.hoisted(() => {
  const mockValues = vi.fn().mockReturnValue(Promise.resolve());
  const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
  return { mockInsert, mockValues };
});
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: mockInsert,
  },
}));
vi.mock(
  "@playa-os/db/schema",
  () =>
    new Proxy(
      { emailLogs: Symbol("emailLogs"), emailRetries: Symbol("emailRetries") },
      {
        get(target, prop) {
          if (prop in target) return target[prop as keyof typeof target];
          return {};
        },
      },
    ),
);

vi.mock("@playa-os/portal-auth/context", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("default-org-id"),
}));

const mockLogError = vi.fn();
const mockLogInfo = vi.fn();
const mockLogWarning = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

describe("sendEmail (queue path)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuppressed.mockResolvedValue(false);
    mockIsQueueEnabled.mockReturnValue(true);
    mockValues.mockReturnValue(Promise.resolve());
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("suppresses email in demo mode before resolving a provider", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";
    const result = await sendEmail({
      to: "presenter@example.test",
      subject: "Demo notice",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });
    delete process.env.PLAYAOS_DEMO_MODE;

    expect(result).toEqual({ success: false, error: "External email is disabled in demo mode", notSent: true });
    expect(getEmailProvider).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("sends camp SES mail directly when the shared queue uses different credentials", async () => {
    const { getEmailProvider } = await import("./providers/resolve");
    const send = vi.fn().mockResolvedValue({ id: "camp-ses-id" });
    vi.mocked(getEmailProvider).mockResolvedValueOnce({ name: "ses", requiresDirectSend: true, sendEmail: send });
    const result = await sendEmail({
      to: "user@example.com",
      subject: "Camp email",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });
    expect(result).toEqual({ success: true, id: "camp-ses-id" });
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ sesMessageId: "camp-ses-id", providerMessageId: null }),
    );
    expect(send).toHaveBeenCalledOnce();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("preserves a name-only SES integration with the queue enabled", async () => {
    const provider = new SesProvider({ fromName: "Rowan from Waffles" }, { configuredIntegration: true });
    const send = vi.spyOn(provider, "sendEmail").mockResolvedValue({ id: "name-only-ses-id" });
    vi.mocked(getEmailProvider).mockResolvedValueOnce(provider);
    mockEnqueue.mockResolvedValue({ msgId: 99 });
    const result = await sendEmail({
      to: "user@example.com",
      subject: "Camp email",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });
    expect(result).toEqual({ success: true, id: "name-only-ses-id" });
    expect(provider.fromName).toBe("Rowan from Waffles");
    expect(send).toHaveBeenCalledOnce();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("enqueues and returns queued id when queue enabled and no attachments", async () => {
    mockEnqueue.mockResolvedValue({ msgId: 42 });

    const result = await sendEmail({
      to: "user@example.com",
      subject: "Queued email",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: true, id: "queued:42" });
    expect(mockEnqueue).toHaveBeenCalledWith(
      "email",
      expect.objectContaining({
        type: "email",
        to: "user@example.com",
        subject: "Queued email",
        emailType: "application_received",
        html: "<html>rendered</html>",
        retryCount: 0,
      }),
    );
    expect(mockProviderSendEmail).not.toHaveBeenCalled();
  });

  it("falls through to direct send when attachments are present", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "direct-123" });

    const result = await sendEmail({
      to: "user@example.com",
      subject: "With attachment",
      react: mockReactElement,
      emailType: "document_reminder",
      attachments: [{ content: "data", filename: "file.pdf" }],
      orgId: "org-1",
    });

    expect(result).toEqual({ success: true, id: "direct-123" });
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockProviderSendEmail).toHaveBeenCalled();
  });

  it("logs a warning (not an error) when enqueue fails transiently and a retry is recorded", async () => {
    mockEnqueue.mockRejectedValue(new Error("Failed to enqueue to email: connection refused"));

    const result = await sendEmail({
      to: "user@example.com",
      subject: "Will fail",
      react: mockReactElement,
      emailType: "payment_reminder",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Failed to enqueue to email: connection refused" });
    expect(mockProviderSendEmail).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ status: "pending", orgId: "org-1" }));
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        action: "sendEmail.enqueue",
        extra: expect.objectContaining({ error: "Failed to enqueue to email: connection refused" }),
      }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs an error (not a warning) when enqueue fails with a payload validation error", async () => {
    mockEnqueue.mockRejectedValue(new Error("Invalid email queue payload: to is required"));

    const result = await sendEmail({
      to: "user@example.com",
      subject: "Will fail",
      react: mockReactElement,
      emailType: "payment_reminder",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Invalid email queue payload: to is required" });
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "sendEmail.enqueue" }),
    );
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("does not enqueue mail to a suppressed recipient", async () => {
    mockIsSuppressed.mockResolvedValueOnce(true);

    const result = await sendEmail({
      to: "suppressed@example.com",
      subject: "Queued email",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Recipient address is suppressed", notSent: true });
    expect(mockIsSuppressed).toHaveBeenCalledWith("suppressed@example.com", "org-1");
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockProviderSendEmail).not.toHaveBeenCalled();
  });
});

describe("sendEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuppressed.mockResolvedValue(false);
    mockIsQueueEnabled.mockReturnValue(false);
    mockValues.mockReturnValue(Promise.resolve());
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("sends email and logs to email_logs on success", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "resend-abc" });

    const result = await sendEmail({
      to: "user@example.com",
      subject: "Test",
      react: mockReactElement,
      emailType: "application_received",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: true, id: "resend-abc" });
    expect(mockProviderSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "user@example.com",
        subject: "Test",
        from: expect.stringContaining("info@playaos.app"),
      }),
    );
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        emailType: "application_received",
        subject: "Test",
        providerMessageId: "resend-abc",
      }),
    );
  });

  it("includes replyTo when provided", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "r-1" });

    await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "interview_reply_forward",
      replyTo: "reply@example.com",
      orgId: "org-1",
    });

    expect(mockProviderSendEmail).toHaveBeenCalledWith(expect.objectContaining({ replyTo: "reply@example.com" }));
  });

  it("catches provider error and reports via logError", async () => {
    mockProviderSendEmail.mockRejectedValue(new Error("Rate limit exceeded"));

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "payment_reminder",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Rate limit exceeded" });
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ action: "sendEmail" }));
  });

  it("catches unexpected throw and returns generic message", async () => {
    mockProviderSendEmail.mockRejectedValue(new Error("Network failure"));

    const result = await sendEmail({
      to: "x@y.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "kitchen_briefing",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Network failure" });
    expect(mockLogError).toHaveBeenCalled();
  });

  it("reports a definite provider rejection as notSent", async () => {
    mockProviderSendEmail.mockRejectedValue(new EmailRejectedError("Invalid `to` field", 422));

    const result = await sendEmail({
      to: "bad",
      subject: "S",
      react: mockReactSpan,
      emailType: "payment_reminder",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Invalid `to` field", notSent: true });
  });

  it("reports an SMTP rejection code as notSent", async () => {
    mockProviderSendEmail.mockRejectedValue(Object.assign(new Error("550 mailbox unavailable"), { responseCode: 550 }));

    const result = await sendEmail({
      to: "gone@example.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "payment_reminder",
      orgId: "org-1",
      immediate: true,
    });

    expect(result).toEqual({ success: false, error: "550 mailbox unavailable", notSent: true });
  });

  it("reports a failure before the provider call as notSent", async () => {
    const { getEmailProvider } = await import("./providers/resolve");
    vi.mocked(getEmailProvider).mockRejectedValueOnce(new Error("Organization not found: org-1"));

    const result = await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "payment_reminder",
      orgId: "org-1",
      immediate: true,
    });

    expect(result).toEqual({ success: false, error: "Organization not found: org-1", notSent: true });
    expect(mockProviderSendEmail).not.toHaveBeenCalled();
  });

  it("returns Unknown error when thrown value is not an Error", async () => {
    mockProviderSendEmail.mockRejectedValue("string error");

    const result = await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "document_reminder",
      orgId: "org-1",
    });

    expect(result).toEqual({ success: false, error: "Unknown error" });
  });

  it("uses provided orgId for email logging instead of default", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "x-1" });

    await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "application_received",
      orgId: "custom-org-id",
    });

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "custom-org-id",
      }),
    );
  });
});

describe("sendBulkEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValues.mockReturnValue(Promise.resolve());
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("returns succeeded and failed counts", async () => {
    mockProviderSendEmail
      .mockResolvedValueOnce({ id: "1" })
      .mockRejectedValueOnce(new Error("Bounced"))
      .mockRejectedValueOnce(new Error("Timeout"));

    const result = await sendBulkEmails(
      [
        { to: "a@b.com", subject: "S1", react: mockReactSpan, memberId: "u1" },
        { to: "b@c.com", subject: "S2", react: mockReactSpan, memberId: "u2" },
        { to: "c@d.com", subject: "S3", react: mockReactSpan, memberId: "u3" },
      ],
      "shift_assignment_notification",
      "org-1",
    );

    expect(result).toEqual({ succeeded: 1, failed: 2, total: 3 });
  });

  it("returns all succeeded when all send", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "x" });

    const result = await sendBulkEmails(
      [
        { to: "a@b.com", subject: "S", react: mockReactSpan, memberId: "u1" },
        { to: "b@c.com", subject: "S", react: mockReactSpan, memberId: "u2" },
      ],
      "shift_reminder",
      "org-1",
    );

    expect(result).toEqual({ succeeded: 2, failed: 0, total: 2 });
  });
});

describe("send-first workflow delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsQueueEnabled.mockReturnValue(true);
    mockIsSuppressed.mockResolvedValue(false);
    mockValues.mockResolvedValue(undefined);
    mockInsert.mockReturnValue({ values: mockValues });
  });
  it("bypasses queue and forwards the provider idempotency key", async () => {
    mockProviderSendEmail.mockResolvedValue({ id: "provider-id" });
    await expect(
      sendEmail({
        to: "member@example.com",
        subject: "Invite",
        react: mockReactElement,
        emailType: "interview_invite",
        orgId: "org",
        immediate: true,
        idempotencyKey: "operation",
      }),
    ).resolves.toMatchObject({ success: true });
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockProviderSendEmail).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: "operation" }));
  });
  it("never schedules a delayed retry after reporting delivery failure", async () => {
    mockProviderSendEmail.mockRejectedValue(new Error("timeout"));
    await expect(
      sendEmail({
        to: "member@example.com",
        subject: "Invite",
        react: mockReactElement,
        emailType: "interview_invite",
        orgId: "org",
        immediate: true,
      }),
    ).resolves.toMatchObject({ success: false });
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
