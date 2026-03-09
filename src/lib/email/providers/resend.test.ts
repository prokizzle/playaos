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
});
