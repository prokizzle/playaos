import { describe, expect, it, vi } from "vitest";

const { mockResendSend } = vi.hoisted(() => ({
  mockResendSend: vi.fn(),
}));

vi.mock("resend", () => ({
  Resend: class MockResend {
    emails = { send: mockResendSend };
  },
}));

vi.mock("@/lib/email/resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

import { ResendProvider } from "./resend";

describe("ResendProvider", () => {
  it("sends email via Resend SDK", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-1" }, error: null });

    const provider = new ResendProvider("re_test_key");
    const result = await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    expect(result).toEqual({ id: "resend-1" });
    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
      }),
    );
  });

  it("throws when Resend returns error", async () => {
    mockResendSend.mockResolvedValue({ data: null, error: { message: "Invalid key" } });

    const provider = new ResendProvider("re_bad_key");
    await expect(
      provider.sendEmail({
        from: "x <x@x.com>",
        to: "y@y.com",
        subject: "S",
        react: {} as React.ReactElement,
      }),
    ).rejects.toThrow("Invalid key");
  });

  it("exposes provider name", () => {
    const provider = new ResendProvider("re_test");
    expect(provider.name).toBe("resend");
  });

  it("passes replyTo when provided", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-2" }, error: null });

    const provider = new ResendProvider("re_test_key");
    await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
      replyTo: "reply@camp.com",
    });

    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        reply_to: "reply@camp.com",
      }),
    );
  });

  it("does not include reply_to when replyTo is undefined", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-3" }, error: null });

    const provider = new ResendProvider("re_test_key");
    await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    const lastCall = mockResendSend.mock.calls[mockResendSend.mock.calls.length - 1][0];
    expect(lastCall).not.toHaveProperty("reply_to");
  });

  it("passes attachments when provided", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-4" }, error: null });

    const provider = new ResendProvider("re_test_key");
    const attachments = [{ filename: "doc.pdf", content: Buffer.from("test") }];
    await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
      attachments,
    });

    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments,
      }),
    );
  });

  it("returns id as undefined when data is null on success", async () => {
    mockResendSend.mockResolvedValue({ data: null, error: null });

    const provider = new ResendProvider("re_test_key");
    const result = await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    expect(result).toEqual({ id: undefined });
  });

  describe("sendTemplate", () => {
    it("sends a template email successfully", async () => {
      mockResendSend.mockResolvedValue({ data: { id: "tmpl-1" }, error: null });

      const provider = new ResendProvider("re_test_key");
      const result = await provider.sendTemplate({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        templateId: "tmpl_abc123",
        variables: { firstName: "Alice", amount: 100 },
      });

      expect(result).toEqual({ id: "tmpl-1" });
      expect(mockResendSend).toHaveBeenCalledWith(
        expect.objectContaining({
          from: "Camp <noreply@camp.com>",
          to: "user@example.com",
          subject: "Welcome",
          template: {
            id: "tmpl_abc123",
            variables: { firstName: "Alice", amount: 100 },
          },
        }),
      );
    });

    it("sends template without variables when not provided", async () => {
      mockResendSend.mockResolvedValue({ data: { id: "tmpl-2" }, error: null });

      const provider = new ResendProvider("re_test_key");
      await provider.sendTemplate({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        templateId: "tmpl_abc123",
      });

      const lastCall = mockResendSend.mock.calls[mockResendSend.mock.calls.length - 1][0];
      expect(lastCall.template).toEqual({ id: "tmpl_abc123" });
      expect(lastCall.template).not.toHaveProperty("variables");
    });

    it("throws when Resend returns error on template send", async () => {
      mockResendSend.mockResolvedValue({ data: null, error: { message: "Template not found" } });

      const provider = new ResendProvider("re_test_key");
      await expect(
        provider.sendTemplate({
          from: "Camp <noreply@camp.com>",
          to: "user@example.com",
          subject: "Welcome",
          templateId: "tmpl_bad",
        }),
      ).rejects.toThrow("Template not found");
    });

    it("passes replyTo on template send", async () => {
      mockResendSend.mockResolvedValue({ data: { id: "tmpl-3" }, error: null });

      const provider = new ResendProvider("re_test_key");
      await provider.sendTemplate({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        templateId: "tmpl_abc123",
        replyTo: "reply@camp.com",
      });

      expect(mockResendSend).toHaveBeenCalledWith(
        expect.objectContaining({
          reply_to: "reply@camp.com",
        }),
      );
    });

    it("does not include reply_to on template send when replyTo is undefined", async () => {
      mockResendSend.mockResolvedValue({ data: { id: "tmpl-4" }, error: null });

      const provider = new ResendProvider("re_test_key");
      await provider.sendTemplate({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        templateId: "tmpl_abc123",
      });

      const lastCall = mockResendSend.mock.calls[mockResendSend.mock.calls.length - 1][0];
      expect(lastCall).not.toHaveProperty("reply_to");
    });

    it("returns id as undefined when data is null on template success", async () => {
      mockResendSend.mockResolvedValue({ data: null, error: null });

      const provider = new ResendProvider("re_test_key");
      const result = await provider.sendTemplate({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        templateId: "tmpl_abc123",
      });

      expect(result).toEqual({ id: undefined });
    });
  });
});
