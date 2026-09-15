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

import nodemailer from "nodemailer";

import { SMTP_TIMEOUTS_MS, SmtpProvider } from "./smtp";

describe("SmtpProvider", () => {
  it("bounds connect, greeting and socket inactivity instead of nodemailer's minutes-long defaults", () => {
    new SmtpProvider({ host: "smtp.example.com", port: 587, secure: false, user: "u", pass: "p" });

    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }),
    );
    expect(SMTP_TIMEOUTS_MS).toEqual({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  });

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

  it("includes attachments when provided", async () => {
    mockSendMail.mockResolvedValue({ messageId: "smtp-attach-1" });

    const provider = new SmtpProvider({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "user",
      pass: "pass",
    });

    await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Invoice",
      react: {} as React.ReactElement,
      attachments: [
        { filename: "invoice.pdf", content: Buffer.from("pdf-data"), contentType: "application/pdf" },
        { filename: "receipt.txt", content: Buffer.from("receipt") },
      ],
    });

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          { filename: "invoice.pdf", content: Buffer.from("pdf-data"), contentType: "application/pdf" },
          { filename: "receipt.txt", content: Buffer.from("receipt") },
        ],
      }),
    );
  });
});
