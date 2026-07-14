import { beforeEach, describe, expect, it, vi } from "vitest";

interface SesCommandInput {
  FromEmailAddress: string;
  Destination: { ToAddresses: string[] };
  ReplyToAddresses?: string[];
  Content: {
    Simple: {
      Subject: { Data: string; Charset: string };
      Body: { Html: { Data: string; Charset: string } };
    };
  };
}

const { mockSend, mockClientConfigs } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockClientConfigs: [] as Array<{ region?: string }>,
}));

vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class MockSESv2Client {
    constructor(config: { region?: string }) {
      mockClientConfigs.push(config);
    }

    send = mockSend;
  },
  SendEmailCommand: class MockSendEmailCommand {
    readonly input: SesCommandInput;

    constructor(input: SesCommandInput) {
      this.input = input;
    }
  },
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn().mockResolvedValue("<p>Rendered body</p>"),
}));

import { render } from "@react-email/components";

import { SesProvider } from "./ses";

function getLastCommandInput(): SesCommandInput {
  const command = mockSend.mock.calls.at(-1)?.[0] as { input: SesCommandInput } | undefined;
  if (!command) throw new Error("SES send was not called");
  return command.input;
}

describe("SesProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientConfigs.length = 0;
    mockSend.mockResolvedValue({ MessageId: "ses-1" });
  });

  it("sends HTML through SES with the platform sender and camp sender name", async () => {
    const provider = new SesProvider({ region: "us-west-2", fromName: "BRC Pickleball Club" });

    const result = await provider.sendEmail({
      from: "Ignored Camp <camp@example.com>",
      to: "member@example.com",
      subject: "Welcome",
      html: "<p>Hello</p>",
    });

    expect(result).toEqual({ id: "ses-1" });
    expect(mockClientConfigs).toEqual([{ region: "us-west-2" }]);
    expect(getLastCommandInput()).toEqual({
      FromEmailAddress: "BRC Pickleball Club <info@playaos.app>",
      Destination: { ToAddresses: ["member@example.com"] },
      Content: {
        Simple: {
          Subject: { Data: "Welcome", Charset: "UTF-8" },
          Body: { Html: { Data: "<p>Hello</p>", Charset: "UTF-8" } },
        },
      },
    });
  });

  it("renders React content and forwards replyTo when provided", async () => {
    const provider = new SesProvider();

    await provider.sendEmail({
      from: "Camp <camp@example.com>",
      to: "member@example.com",
      subject: "Question",
      react: {} as React.ReactElement,
      replyTo: "lead@example.com",
    });

    expect(render).toHaveBeenCalledWith({} as React.ReactElement);
    expect(getLastCommandInput()).toMatchObject({
      FromEmailAddress: "PlayaOS <info@playaos.app>",
      ReplyToAddresses: ["lead@example.com"],
      Content: {
        Simple: {
          Body: { Html: { Data: "<p>Rendered body</p>", Charset: "UTF-8" } },
        },
      },
    });
  });

  it("rejects attachments before sending through SES", async () => {
    const provider = new SesProvider();

    await expect(
      provider.sendEmail({
        from: "Camp <camp@example.com>",
        to: "member@example.com",
        subject: "Documents",
        html: "<p>Attached</p>",
        attachments: [{ filename: "doc.pdf", content: Buffer.from("pdf") }],
      }),
    ).rejects.toThrow("SES provider does not support attachments");

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rejects sends without HTML or React content", async () => {
    const provider = new SesProvider();

    await expect(
      provider.sendEmail({
        from: "Camp <camp@example.com>",
        to: "member@example.com",
        subject: "Missing body",
      } as Parameters<SesProvider["sendEmail"]>[0]),
    ).rejects.toThrow("SES email requires HTML content");

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rejects sender names containing line breaks", () => {
    expect(() => new SesProvider({ fromName: "Camp\r\nBcc: attacker@example.com" })).toThrow(
      "SES from name cannot contain line breaks",
    );
  });
});
