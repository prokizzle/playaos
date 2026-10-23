import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCheckRateLimit, mockHeaders, mockLogError, mockLogWarning, mockSendEmail } = vi.hoisted(() => ({
  mockCheckRateLimit: vi.fn(),
  mockHeaders: vi.fn(),
  mockLogError: vi.fn(),
  mockLogWarning: vi.fn(),
  mockSendEmail: vi.fn(),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: mockSendEmail,
}));

vi.mock("@/lib/google/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mockLogError,
  logWarning: mockLogWarning,
}));

vi.mock("next/headers", () => ({
  headers: mockHeaders,
}));

import { submitSupportRequest } from "./actions";

function formData(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    data.set(key, value);
  }
  return data;
}

describe("submitSupportRequest", () => {
  beforeEach(() => {
    mockCheckRateLimit.mockReset();
    mockCheckRateLimit.mockReturnValue(true);
    mockHeaders.mockReset();
    mockHeaders.mockResolvedValue({
      get: vi.fn((name: string) => (name === "x-forwarded-for" ? "203.0.113.10, 10.0.0.1" : null)),
    });
    mockLogError.mockReset();
    mockLogWarning.mockReset();
    mockSendEmail.mockReset();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("sends a support request email", async () => {
    const result = await submitSupportRequest(
      formData({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Sign-in or magic link",
        message: "I cannot get my magic link to work on iOS.",
        device: "iPhone 15",
        appVersion: "1.2.3",
      }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockCheckRateLimit).toHaveBeenCalledWith("support:203.0.113.10");
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "info@wafflecamp.com",
        subject: "Support request: Sign-in or magic link",
        replyTo: "ada@example.com",
        emailType: "support_request",
        templateVariables: expect.objectContaining({
          name: "Ada Lovelace",
          email: "ada@example.com",
          topic: "Sign-in or magic link",
          message: "I cannot get my magic link to work on iOS.",
          device: "iPhone 15",
          appVersion: "1.2.3",
        }),
      }),
    );
  });

  it("returns a validation error for incomplete submissions", async () => {
    const result = await submitSupportRequest(
      formData({
        name: "",
        email: "not-an-email",
        topic: "Other",
        message: "Short",
      }),
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toBe("Name is required.");
    }
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("normalizes missing fields before validation", async () => {
    const result = await submitSupportRequest(new FormData());

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toBe("Name is required.");
    }
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("treats honeypot submissions as successful without sending email", async () => {
    const result = await submitSupportRequest(
      formData({
        name: "Spam Bot",
        email: "bot@example.com",
        topic: "Other",
        message: "This message is long enough to pass validation.",
        website: "https://example.com",
      }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("treats overlong honeypot submissions as successful before validation", async () => {
    const result = await submitSupportRequest(
      formData({
        website: "x".repeat(5000),
      }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("blocks rate-limited support requests before sending email", async () => {
    mockCheckRateLimit.mockReturnValue(false);

    const result = await submitSupportRequest(
      formData({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Sign-in or magic link",
        message: "I cannot get my magic link to work on iOS.",
      }),
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toBe("Too many support requests. Please wait a few minutes before trying again.");
    }
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      "support request rate limited",
      expect.objectContaining({
        action: "submitSupportRequest.rateLimit",
      }),
    );
  });

  it("returns an error when the support email cannot be sent", async () => {
    mockSendEmail.mockResolvedValue({ success: false, error: "Email provider unavailable." });

    const result = await submitSupportRequest(
      formData({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Sign-in or magic link",
        message: "I cannot get my magic link to work on iOS.",
      }),
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("UNKNOWN");
      expect(result.error).toBe("Email provider unavailable.");
    }
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), { action: "submitSupportRequest" });
  });
});
