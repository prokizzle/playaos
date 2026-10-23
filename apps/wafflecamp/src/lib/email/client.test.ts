import React from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sendBulkEmails, sendEmail } from "./client";

const mockReactElement = React.createElement("div", null, "Hi");
const mockReactSpan = React.createElement("span");

const { mockEmailLogsUpdate, mockEmailLogsUpdateEq, mockPublishEmailJob, mockEmailLogInsert, mockEmailLogUpsert } =
  vi.hoisted(() => ({
    mockEmailLogsUpdate: vi.fn(),
    mockEmailLogsUpdateEq: vi.fn(),
    mockPublishEmailJob: vi.fn(),
    mockEmailLogInsert: vi.fn(),
    mockEmailLogUpsert: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    from: vi.fn(() => ({
      insert: vi.fn().mockResolvedValue({ error: null }),
    })),
  }),
  createServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      upsert: (...args: unknown[]) => {
        mockEmailLogUpsert(...args);
        return {
          select: vi.fn().mockReturnValue({
            single: mockEmailLogInsert,
          }),
        };
      },
      update: mockEmailLogsUpdate,
    })),
  })),
}));

vi.mock("@/lib/queue/email-queue", () => ({
  publishEmailJob: (...args: unknown[]) => mockPublishEmailJob(...args),
}));

const { mockPublishSqsJob } = vi.hoisted(() => ({ mockPublishSqsJob: vi.fn() }));
vi.mock("./sqs-client", () => ({
  publishEmailJob: (...args: unknown[]) => mockPublishSqsJob(...args),
}));

const { mockSendViaSmtp } = vi.hoisted(() => ({ mockSendViaSmtp: vi.fn() }));
vi.mock("./local-smtp", () => ({
  sendViaSmtp: (...args: unknown[]) => mockSendViaSmtp(...args),
}));

vi.mock("@react-email/render", () => ({
  render: vi.fn().mockResolvedValue("<html>rendered</html>"),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

const mockLogError = vi.fn();
const mockLogInfo = vi.fn();
const mockLogWarning = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

describe("sendEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPublishEmailJob.mockResolvedValue(undefined);
    mockEmailLogsUpdate.mockReturnValue({ eq: mockEmailLogsUpdateEq });
    mockEmailLogsUpdateEq.mockResolvedValue({ error: null });
    mockEmailLogInsert.mockResolvedValue({ data: { id: "test-email-log" }, error: null });
  });

  it("publishes email job to pgmq with correct fields", async () => {
    const result = await sendEmail({
      to: "user@example.com",
      subject: "Test",
      react: mockReactElement,
      emailType: "application_received",
      memberId: "user-1",
    });

    expect(result).toEqual({ success: true });
    expect(mockPublishEmailJob).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "email",
        to: "user@example.com",
        subject: "Test",
        html: "<html>rendered</html>",
        emailType: "application_received",
        memberId: "user-1",
      }),
    );
  });

  it("includes replyTo when provided", async () => {
    await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "interview_reply_forward",
      replyTo: "reply@wafflecamp.com",
    });

    expect(mockPublishEmailJob).toHaveBeenCalledWith(expect.objectContaining({ replyTo: "reply@wafflecamp.com" }));
  });

  it("returns failure when publishEmailJob throws", async () => {
    mockPublishEmailJob.mockRejectedValue(new Error("pgmq unavailable"));

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "payment_reminder",
    });

    expect(result).toEqual({ success: false, error: "pgmq unavailable" });
    expect(mockLogError).toHaveBeenCalled();
  });

  it("marks the queued email log as failed when enqueueing throws", async () => {
    mockPublishEmailJob.mockRejectedValue(new Error("TypeError: fetch failed"));

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "new_applicant_notification",
    });

    expect(result).toEqual({ success: false, error: "TypeError: fetch failed" });
    expect(mockEmailLogsUpdate).toHaveBeenCalledWith({
      status: "failed",
      error: "TypeError: fetch failed",
    });
    expect(mockEmailLogsUpdateEq).toHaveBeenCalledWith("id", "test-email-log");
  });

  describe("email_logs insert resilience", () => {
    // The insert is a Supabase HTTP call; a TLS reset there used to page us on
    // every applicant submission even though the email itself still went out
    // (WAFFLES-ADMIN-78).
    const TRANSIENT = { message: "TypeError: fetch failed", details: "ECONNRESET" };

    // The retry backoff is real time (250ms, then 1s). Fake timers keep the retry
    // paths off the suite's wall clock.
    const sendWithRetries = async (): Promise<Awaited<ReturnType<typeof sendEmail>>> => {
      vi.useFakeTimers();
      try {
        const pending = sendEmail({
          to: "u@e.com",
          subject: "Subj",
          react: mockReactSpan,
          emailType: "application_received",
        });
        await vi.runAllTimersAsync();
        return await pending;
      } finally {
        vi.useRealTimers();
      }
    };

    it("retries a transient insert failure and keeps the log id", async () => {
      mockEmailLogInsert
        .mockResolvedValueOnce({ data: null, error: TRANSIENT })
        .mockResolvedValueOnce({ data: { id: "test-email-log" }, error: null });

      const result = await sendWithRetries();

      expect(result).toEqual({ success: true });
      expect(mockEmailLogInsert).toHaveBeenCalledTimes(2);
      // Retry reuses the client-generated id, so a lost response can't orphan a row.
      const ids = mockEmailLogUpsert.mock.calls.map(([row]) => (row as { id: string }).id);
      expect(ids).toHaveLength(2);
      expect(ids[0]).toBe(ids[1]);
      expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(mockPublishEmailJob).toHaveBeenCalledWith(expect.objectContaining({ emailLogId: "test-email-log" }));
    });

    it("warns instead of erroring when the insert stays transiently broken", async () => {
      mockEmailLogInsert.mockResolvedValue({ data: null, error: TRANSIENT });

      const result = await sendWithRetries();

      expect(result).toEqual({ success: true });
      expect(mockLogWarning).toHaveBeenCalledWith(
        expect.stringContaining("email_logs"),
        expect.objectContaining({ action: "sendEmail.logInsert" }),
      );
      expect(mockLogError).not.toHaveBeenCalled();
      expect(mockPublishEmailJob).toHaveBeenCalled();
    });

    it("still reports a permanent insert failure as an error", async () => {
      mockEmailLogInsert.mockResolvedValue({
        data: null,
        error: { message: "permission denied for table email_logs" },
      });

      await sendEmail({
        to: "u@e.com",
        subject: "Subj",
        react: mockReactSpan,
        emailType: "application_received",
      });

      expect(mockEmailLogInsert).toHaveBeenCalledTimes(1);
      expect(mockLogError).toHaveBeenCalled();
      expect(mockPublishEmailJob).toHaveBeenCalled();
    });
  });

  it("returns Unknown error when thrown value is not an Error", async () => {
    mockPublishEmailJob.mockRejectedValue("string error");

    const result = await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "document_reminder",
    });

    expect(result).toEqual({ success: false, error: "Unknown error" });
  });

  it("logs error and continues when email_log insert fails", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn(() => ({
        upsert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: { message: "DB write failed" } }),
          }),
        }),
      })),
    } as never);

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "payment_reminder",
    });

    expect(result).toEqual({ success: true });
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "DB write failed" }),
      expect.objectContaining({ action: "sendEmail.logInsert" }),
    );
    expect(mockPublishEmailJob).toHaveBeenCalled();
  });

  it("includes base64-encoded Buffer attachments in the email payload", async () => {
    const fileContent = Buffer.from("PDF content here");

    await sendEmail({
      to: "u@e.com",
      subject: "With attachment",
      react: mockReactSpan,
      emailType: "shift_assignment_notification",
      attachments: [{ filename: "waiver.pdf", content: fileContent, contentType: "application/pdf" }],
    });

    expect(mockPublishEmailJob).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          expect.objectContaining({
            filename: "waiver.pdf",
            content: fileContent.toString("base64"),
            contentType: "application/pdf",
          }),
        ],
      }),
    );
  });

  it("includes string attachments directly in the email payload", async () => {
    await sendEmail({
      to: "u@e.com",
      subject: "With string attachment",
      react: mockReactSpan,
      emailType: "shift_assignment_notification",
      attachments: [{ filename: "note.txt", content: "plain text content" }],
    });

    expect(mockPublishEmailJob).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [expect.objectContaining({ filename: "note.txt", content: "plain text content" })],
      }),
    );
  });

  it("routes through SES → SQS when EMAIL_PROVIDER=ses and no attachments", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "ses");
    mockPublishSqsJob.mockResolvedValue(undefined);

    const result = await sendEmail({
      to: "u@e.com",
      subject: "SES email",
      react: mockReactSpan,
      emailType: "payment_reminder",
    });

    expect(result).toEqual({ success: true });
    expect(mockPublishSqsJob).toHaveBeenCalledWith(
      expect.objectContaining({ type: "email", emailType: "payment_reminder" }),
    );
    expect(mockPublishEmailJob).not.toHaveBeenCalled();

    vi.unstubAllEnvs();
  });

  it("falls back to pgmq when EMAIL_PROVIDER=ses but SQS throws", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "ses");
    mockPublishSqsJob.mockRejectedValue(new Error("AWS suspended"));
    mockPublishEmailJob.mockResolvedValue(undefined);

    const result = await sendEmail({
      to: "u@e.com",
      subject: "SES fallback",
      react: mockReactSpan,
      emailType: "payment_reminder",
    });

    expect(result).toEqual({ success: true });
    expect(mockPublishSqsJob).toHaveBeenCalled();
    expect(mockPublishEmailJob).toHaveBeenCalledWith(expect.objectContaining({ type: "email" }));
    expect(mockLogError).toHaveBeenCalled();

    vi.unstubAllEnvs();
  });

  it("routes attachments through pgmq even when EMAIL_PROVIDER=ses", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "ses");
    mockPublishEmailJob.mockResolvedValue(undefined);

    await sendEmail({
      to: "u@e.com",
      subject: "With attachment",
      react: mockReactSpan,
      emailType: "shift_assignment_notification",
      attachments: [{ filename: "doc.pdf", content: "base64data" }],
    });

    // SES path is skipped for attachments; goes straight to pgmq
    expect(mockPublishSqsJob).not.toHaveBeenCalled();
    expect(mockPublishEmailJob).toHaveBeenCalled();

    vi.unstubAllEnvs();
  });
});

describe("sendEmail — broadcastId truthy branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPublishEmailJob.mockResolvedValue(undefined);
  });

  it("includes broadcastId in payload when provided", async () => {
    await sendEmail({
      to: "u@e.com",
      subject: "Broadcast email",
      react: mockReactSpan,
      emailType: "shift_reminder",
      broadcastId: "broadcast-abc",
    });

    expect(mockPublishEmailJob).toHaveBeenCalledWith(expect.objectContaining({ broadcastId: "broadcast-abc" }));
  });
});

describe("sendEmail — IS_LOCAL_DEV path", () => {
  let originalNodeEnv: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    vi.resetModules();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.resetModules();
  });

  it("routes to Mailpit via sendViaSmtp and inserts email_log on success", async () => {
    mockSendViaSmtp.mockResolvedValue({ success: true });
    const { sendEmail: sendEmailDev } = await import("./client");

    const result = await sendEmailDev({
      to: "dev@local.com",
      subject: "Local dev test",
      react: mockReactElement,
      emailType: "payment_reminder",
    });

    expect(result).toEqual({ success: true });
    expect(mockSendViaSmtp).toHaveBeenCalled();
    expect(mockPublishEmailJob).not.toHaveBeenCalled();
  });

  it("returns SMTP failure and skips email_log insert when sendViaSmtp returns success=false", async () => {
    mockSendViaSmtp.mockResolvedValue({ success: false, error: "SMTP connection refused" });
    const { sendEmail: sendEmailDev } = await import("./client");

    const result = await sendEmailDev({
      to: "dev@local.com",
      subject: "Fail test",
      react: mockReactElement,
      emailType: "application_received",
    });

    expect(result).toEqual({ success: false, error: "SMTP connection refused" });
  });

  it("uses provided templateId and templateVariables in email_log insert", async () => {
    const mockFrom = vi.fn(() => ({ insert: vi.fn().mockResolvedValue({ error: null }) }));
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockResolvedValueOnce({ from: mockFrom } as never);

    mockSendViaSmtp.mockResolvedValue({ success: true });
    const { sendEmail: sendEmailDev } = await import("./client");

    await sendEmailDev({
      to: "dev@local.com",
      subject: "Template test",
      react: mockReactElement,
      emailType: "payment_reminder",
      templateId: "custom_template",
      templateVariables: { amount: 100 },
    });

    expect(mockFrom).toHaveBeenCalledWith("email_logs");
    const insertArgs = mockFrom.mock.results[0].value.insert.mock.calls[0][0];
    expect(insertArgs.template_id).toBe("custom_template");
    expect(insertArgs.template_variables).toEqual({ amount: 100 });
  });
});

describe("sendBulkEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns succeeded and failed counts", async () => {
    mockPublishEmailJob
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("pgmq error"))
      .mockRejectedValueOnce(new Error("Timeout"));

    const result = await sendBulkEmails(
      [
        { to: "a@b.com", subject: "S1", react: mockReactSpan, memberId: "u1" },
        { to: "b@c.com", subject: "S2", react: mockReactSpan, memberId: "u2" },
        { to: "c@d.com", subject: "S3", react: mockReactSpan, memberId: "u3" },
      ],
      "shift_assignment_notification",
    );

    expect(result).toEqual({ succeeded: 1, failed: 2, total: 3 });
  });

  it("returns all succeeded when all publish", async () => {
    mockPublishEmailJob.mockResolvedValue(undefined);

    const result = await sendBulkEmails(
      [
        { to: "a@b.com", subject: "S", react: mockReactSpan, memberId: "u1" },
        { to: "b@c.com", subject: "S", react: mockReactSpan, memberId: "u2" },
      ],
      "shift_reminder",
    );

    expect(result).toEqual({ succeeded: 2, failed: 0, total: 2 });
  });
});

describe("sendEmail enqueue failure classification", () => {
  // A transport blip on the pgmq hand-off leaves a retryable email_logs row that
  // the email-retry cron re-sends, so it must not page (WAFFLES-ADMIN-7D).
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmailLogsUpdate.mockReturnValue({ eq: mockEmailLogsUpdateEq });
    mockEmailLogsUpdateEq.mockResolvedValue({ error: null });
  });

  it("warns instead of paging when a retryable template hits a transport failure", async () => {
    mockPublishEmailJob.mockRejectedValue(
      new Error("Failed to enqueue application_received to email_send: TypeError: fetch failed"),
    );

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "application_received",
    });

    expect(result.success).toBe(false);
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("fetch failed"),
      expect.objectContaining({ action: "sendEmail.queue.transient" }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
    // Still marked failed so the cron picks it up.
    expect(mockEmailLogsUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("still pages when the template has no retry renderer", async () => {
    mockPublishEmailJob.mockRejectedValue(new Error("TypeError: fetch failed"));

    await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "application_received",
      templateId: "meeting_invitation",
    });

    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "sendEmail.queue" }),
    );
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("still pages for a non-transport enqueue failure", async () => {
    mockPublishEmailJob.mockRejectedValue(new Error("permission denied for function email_queue_send"));

    await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "application_received",
    });

    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "sendEmail.queue" }),
    );
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("still pages when no email_logs row was written", async () => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn(() => ({
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: { message: "permission denied" } }),
          }),
        }),
      })),
    } as never);
    mockPublishEmailJob.mockRejectedValue(new Error("TypeError: fetch failed"));

    await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "application_received",
    });

    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "sendEmail.queue" }),
    );
    expect(mockLogWarning).not.toHaveBeenCalled();
  });
});

describe("sendEmail under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backendFlag.backend = "playaos";
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("does not write email_logs, enqueue, or send, and logs a skip line", async () => {
    const result = await sendEmail({
      to: "user@example.com",
      subject: "Test",
      react: mockReactElement,
      emailType: "application_received",
      templateId: "interview_invite",
    });

    expect(result).toEqual({ success: false, error: expect.stringContaining("PLAYAOS_BACKEND=playaos") });
    expect(mockEmailLogUpsert).not.toHaveBeenCalled();
    expect(mockEmailLogInsert).not.toHaveBeenCalled();
    expect(mockPublishEmailJob).not.toHaveBeenCalled();
    expect(mockPublishSqsJob).not.toHaveBeenCalled();
    expect(mockSendViaSmtp).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(expect.stringContaining("PLAYAOS_BACKEND=playaos"), {
      action: "sendEmail.skipped.playaosBackend",
      extra: { emailType: "application_received", templateId: "interview_invite" },
    });
  });

  it("counts every bulk email as failed without sending", async () => {
    const result = await sendBulkEmails(
      [{ to: "a@b.com", subject: "S", react: mockReactElement, memberId: "u1" }],
      "admin_broadcast",
    );

    expect(result).toEqual({ succeeded: 0, failed: 1, total: 1 });
    expect(mockPublishEmailJob).not.toHaveBeenCalled();
  });
});
