import { beforeEach, describe, expect, it, vi } from "vitest";

interface SesCommandInput {
  FromEmailAddress: string;
  ConfigurationSetName?: string;
  Destination: { ToAddresses: string[] };
  ReplyToAddresses?: string[];
  Content: {
    Simple: {
      Subject: { Data: string; Charset: string };
      Body: { Html: { Data: string; Charset: string } };
    };
  };
}

const { mockSend, mockClientConfigs, MockNodeHttpHandler } = vi.hoisted(() => {
  class MockNodeHttpHandler {
    connectionTimeout: number;
    requestTimeout: number;
    constructor(opts: { connectionTimeout: number; requestTimeout: number }) {
      this.connectionTimeout = opts.connectionTimeout;
      this.requestTimeout = opts.requestTimeout;
    }
  }
  return {
    mockSend: vi.fn(),
    mockClientConfigs: [] as Array<Record<string, unknown>>,
    MockNodeHttpHandler,
  };
});

vi.mock("@smithy/node-http-handler", () => ({
  NodeHttpHandler: MockNodeHttpHandler,
}));

vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class MockSESv2Client {
    constructor(config: Record<string, unknown>) {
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

vi.mock("react-email", () => ({
  render: vi.fn().mockResolvedValue("<p>Rendered body</p>"),
}));

import { render } from "react-email";

import { SesProvider } from "./ses";

function getLastCommandInput(): SesCommandInput {
  const command = mockSend.mock.calls.at(-1)?.[0] as { input: SesCommandInput } | undefined;
  if (!command) throw new Error("SES send was not called");
  return command.input;
}

describe("SesProvider", () => {
  it("allows durable send-once callers to disable AWS SDK retries", () => {
    new SesProvider({ fromAddress: "camp@example.com" }, { configuredIntegration: true, maxAttempts: 1 });
    expect(mockClientConfigs.at(-1)).toMatchObject({ maxAttempts: 1 });
  });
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
    expect(mockClientConfigs).toHaveLength(1);
    expect(mockClientConfigs[0]?.region).toBe("us-west-2");
    expect(mockClientConfigs[0]?.requestHandler).toEqual(
      expect.objectContaining({ connectionTimeout: 5_000, requestTimeout: 15_000 }),
    );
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

  it("selects the configured event pipeline without changing the identity default", async () => {
    const provider = new SesProvider({ configurationSetName: "playaos-production" });
    await provider.sendEmail({
      from: "Camp <camp@example.com>",
      to: "member@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
    });
    expect(getLastCommandInput().ConfigurationSetName).toBe("playaos-production");
    expect(provider.requiresDirectSend).toBe(true);
  });

  it.each(["", " ", "invalid name", "a".repeat(65), "bad/set"])(
    "rejects invalid configuration set %s without exposing configuration",
    (configurationSetName) => {
      expect(() => new SesProvider({ configurationSetName })).toThrow("Invalid SES configuration");
      expect(mockClientConfigs).toHaveLength(0);
    },
  );

  it("uses the configured camp identity and credentials, ignoring message From", async () => {
    const credentials = { accessKeyId: "camp-key", secretAccessKey: "camp-secret", sessionToken: "camp-session" };
    await new SesProvider({
      fromAddress: "info@wafflecamp.com",
      fromName: "Waffles",
      region: "us-west-2",
      credentials,
    }).sendEmail({
      from: "wrong@example.com",
      to: "member@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
    });
    expect(mockClientConfigs[0]).toMatchObject({ credentials, region: "us-west-2" });
    expect(getLastCommandInput().FromEmailAddress).toBe("Waffles <info@wafflecamp.com>");
  });

  it("requires direct dispatch for any explicitly configured SES integration", () => {
    expect(new SesProvider().requiresDirectSend).toBe(false);
    expect(new SesProvider({ configurationSetName: "events" }).requiresDirectSend).toBe(true);
    expect(new SesProvider({ fromAddress: "info@wafflecamp.com" }).requiresDirectSend).toBe(true);
    expect(new SesProvider({ region: "us-west-2" }).requiresDirectSend).toBe(true);
    expect(new SesProvider({ credentials: { accessKeyId: "key", secretAccessKey: "secret" } }).requiresDirectSend).toBe(
      true,
    );
  });

  it.each([
    { fromAddress: "" },
    { fromAddress: "bad@example.com\r\nBcc: x@example.com" },
    { fromAddress: "Name <info@wafflecamp.com>" },
    { credentials: { accessKeyId: "key" } },
    { credentials: { accessKeyId: "key", secretAccessKey: "" } },
  ])("rejects invalid explicit SES configuration without exposing it", (config) => {
    expect(() => new SesProvider(config as ConstructorParameters<typeof SesProvider>[0])).toThrow(
      "Invalid SES configuration",
    );
    expect(mockClientConfigs).toHaveLength(0);
  });

  it("quotes a sender name with special characters and encodes a non-ASCII one", async () => {
    await new SesProvider({ fromName: "Camp (Oasis), BRC" }).sendEmail({
      from: "ignored@example.com",
      to: "member@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
    });
    expect(getLastCommandInput().FromEmailAddress).toBe('"Camp (Oasis), BRC" <info@playaos.app>');

    await new SesProvider({ fromName: "Café Oasis" }).sendEmail({
      from: "ignored@example.com",
      to: "member@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
    });
    expect(getLastCommandInput().FromEmailAddress).toBe(
      `=?UTF-8?B?${Buffer.from("Café Oasis").toString("base64")}?= <info@playaos.app>`,
    );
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
