import React from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendBulkEmails, sendEmail } from "./client";

const mockReactElement = React.createElement("div", null, "Hi");
const mockReactSpan = React.createElement("span");

const { mockResendSend } = vi.hoisted(() => ({
  mockResendSend: vi.fn(),
}));
vi.mock("@/lib/email/resend-client", () => ({
  getResend: () => ({
    emails: { send: mockResendSend },
  }),
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

const { mockInsert, mockValues } = vi.hoisted(() => {
  const mockValues = vi.fn().mockReturnValue(Promise.resolve());
  const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
  return { mockInsert, mockValues };
});
vi.mock("@/lib/drizzle", () => ({
  db: {
    insert: mockInsert,
  },
}));
vi.mock("@/lib/drizzle/schema/schema", () => ({
  emailLogs: Symbol("emailLogs"),
}));

vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("default-org-id"),
}));

const mockLogError = vi.fn();
const mockLogInfo = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
}));

describe("sendEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValues.mockReturnValue(Promise.resolve());
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("sends email and logs to email_logs on success", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-abc" }, error: null });

    const result = await sendEmail({
      to: "user@example.com",
      subject: "Test",
      react: mockReactElement,
      emailType: "application_received",
    });

    expect(result).toEqual({ success: true, id: "resend-abc" });
    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "user@example.com",
        subject: "Test",
        from: expect.stringContaining("noreply@example.com"),
      }),
    );
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        emailType: "application_received",
        subject: "Test",
      }),
    );
  });

  it("includes reply_to when provided", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "r-1" }, error: null });

    await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "interview_reply_forward",
      replyTo: "reply@example.com",
    });

    expect(mockResendSend).toHaveBeenCalledWith(expect.objectContaining({ reply_to: "reply@example.com" }));
  });

  it("throws Resend error then catches and reports via logError", async () => {
    mockResendSend.mockResolvedValue({
      data: null,
      error: { message: "Rate limit exceeded" },
    });

    const result = await sendEmail({
      to: "u@e.com",
      subject: "Subj",
      react: mockReactSpan,
      emailType: "payment_reminder",
    });

    // Resend returns an error object (not Error instance), so catch returns "Unknown error"
    expect(result).toEqual({ success: false, error: "Unknown error" });
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Rate limit exceeded" }),
      expect.objectContaining({ action: "sendEmail" }),
    );
  });

  it("catches unexpected throw and returns generic message", async () => {
    mockResendSend.mockRejectedValue(new Error("Network failure"));

    const result = await sendEmail({
      to: "x@y.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "kitchen_briefing",
    });

    expect(result).toEqual({ success: false, error: "Network failure" });
    expect(mockLogError).toHaveBeenCalled();
  });

  it("returns Unknown error when thrown value is not an Error", async () => {
    mockResendSend.mockRejectedValue("string error");

    const result = await sendEmail({
      to: "a@b.com",
      subject: "S",
      react: mockReactSpan,
      emailType: "document_reminder",
    });

    expect(result).toEqual({ success: false, error: "Unknown error" });
  });
});

describe("sendBulkEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValues.mockReturnValue(Promise.resolve());
    mockInsert.mockReturnValue({ values: mockValues });
  });

  it("returns succeeded and failed counts", async () => {
    mockResendSend
      .mockResolvedValueOnce({ data: { id: "1" }, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Bounced" },
      })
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

  it("returns all succeeded when all send", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "x" }, error: null });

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
