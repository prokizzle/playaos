import React from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockIsRetryable, mockRerenderEmail, mockSendEmail } = vi.hoisted(() => ({
  mockIsRetryable: vi.fn(),
  mockRerenderEmail: vi.fn(),
  mockSendEmail: vi.fn(),
}));

vi.mock("@/lib/email/retry-registry", () => ({
  isRetryable: (...args: unknown[]) => mockIsRetryable(...args),
  rerenderEmail: (...args: unknown[]) => mockRerenderEmail(...args),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

import { canRetry, executeRetry, type RetryableLog, type SupabaseServiceClient } from "@/lib/email/retry-executor";

const retryableLog: RetryableLog = {
  id: "email-log-1",
  status: "failed",
  template_id: "application_received",
  template_variables: { firstName: "Avery" },
  recipient_email: "avery@example.com",
  user_id: "user-1",
  email_type: "application_received",
};

function createSupabaseMock(responses: Array<{ data: Array<{ id: string }>; error: null }>) {
  const builder = {
    update: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    select: vi.fn(() => Promise.resolve(responses.shift() ?? { data: [], error: null })),
  };
  const supabase = {
    from: vi.fn(() => builder),
  };
  return { supabase: supabase as unknown as SupabaseServiceClient, builder };
}

describe("canRetry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires a registered template and recipient", () => {
    mockIsRetryable.mockReturnValue(true);

    expect(canRetry({ template_id: "application_received", recipient_email: "avery@example.com" })).toBe(true);
    expect(canRetry({ template_id: "application_received", recipient_email: null })).toBe(false);
    expect(canRetry({ template_id: "application_received", recipient_email: "" })).toBe(false);
    expect(canRetry({ template_id: "application_received", recipient_email: "   " })).toBe(false);

    mockIsRetryable.mockReturnValue(false);
    expect(canRetry({ template_id: "missing", recipient_email: "avery@example.com" })).toBe(false);
  });
});

describe("executeRetry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRerenderEmail.mockResolvedValue({
      subject: "Retried subject",
      react: React.createElement("div"),
    });
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("claims, sends, then marks the original email as retried", async () => {
    const { supabase, builder } = createSupabaseMock([
      { data: [{ id: "email-log-1" }], error: null },
      { data: [{ id: "email-log-1" }], error: null },
    ]);

    await executeRetry(retryableLog, supabase);

    expect(builder.update).toHaveBeenNthCalledWith(1, { status: "retrying", error: null });
    expect(builder.update).toHaveBeenNthCalledWith(2, { status: "retried", error: "Superseded by a new send" });
    expect(builder.eq).toHaveBeenCalledWith("id", retryableLog.id);
    expect(builder.eq).toHaveBeenCalledWith("status", retryableLog.status);
    expect(builder.eq).toHaveBeenCalledWith("status", "retrying");
    expect(mockSendEmail).toHaveBeenCalledWith({
      to: "avery@example.com",
      subject: "Retried subject",
      react: expect.any(Object),
      memberId: "user-1",
      emailType: "application_received",
      templateId: "application_received",
      templateVariables: { firstName: "Avery" },
    });
  });

  it("rolls back to the prior status and throws when sendEmail returns success false", async () => {
    const { supabase, builder } = createSupabaseMock([
      { data: [{ id: "email-log-1" }], error: null },
      { data: [{ id: "email-log-1" }], error: null },
    ]);
    mockSendEmail.mockResolvedValue({ success: false, error: "Queue unavailable" });

    await expect(executeRetry(retryableLog, supabase)).rejects.toThrow("Queue unavailable");

    expect(builder.update).toHaveBeenNthCalledWith(1, { status: "retrying", error: null });
    expect(builder.update).toHaveBeenNthCalledWith(2, { status: "failed", error: "Queue unavailable" });
    expect(builder.update).not.toHaveBeenCalledWith({ status: "retried", error: "Superseded by a new send" });
  });

  it("does not send when the original row cannot be claimed", async () => {
    const { supabase } = createSupabaseMock([{ data: [], error: null }]);

    await expect(executeRetry(retryableLog, supabase)).rejects.toThrow("Email retry already claimed or status changed");

    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});
