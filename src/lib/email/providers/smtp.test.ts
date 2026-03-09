import { describe, expect, it, vi } from "vitest";

const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({ sendMail: mockSendMail }),
  },
}));

vi.mock("react-dom/server", () => ({
  renderToStaticMarkup: vi.fn().mockReturnValue("<div>Hello</div>"),
}));

import { SmtpProvider } from "./smtp";

describe("SmtpProvider", () => {
  it("sends email via SMTP transport", async () => {
    mockSendMail.mockResolvedValue({ messageId: "smtp-1" });

    const provider = new SmtpProvider({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "user",
      pass: "pass",
    });

    const result = await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    expect(result).toEqual({ id: "smtp-1" });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        html: "<div>Hello</div>",
      }),
    );
  });

  it("exposes provider name", () => {
    const provider = new SmtpProvider({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "u",
      pass: "p",
    });
    expect(provider.name).toBe("smtp");
  });
});
