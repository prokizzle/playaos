import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { render } from "@react-email/components";

import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

interface SesCredentials {
  region?: string;
  fromName?: string;
}

const DEFAULT_FROM_ADDRESS = "info@playaos.app";
const DEFAULT_FROM_NAME = "PlayaOS";

function normalizeFromName(fromName: string | undefined): string {
  const value = fromName?.trim();
  if (!value) return DEFAULT_FROM_NAME;
  if (/[\r\n]/.test(value)) {
    throw new Error("SES from name cannot contain line breaks");
  }
  return value;
}

export class SesProvider implements EmailProvider {
  readonly name = "ses";
  private readonly client: SESv2Client;
  private readonly fromAddress: string;
  private readonly fromName: string;

  constructor(credentials: SesCredentials = {}) {
    this.client = new SESv2Client({ region: credentials.region ?? process.env.AWS_REGION ?? "us-east-1" });
    this.fromAddress = DEFAULT_FROM_ADDRESS;
    this.fromName = normalizeFromName(credentials.fromName);
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    if (params.attachments?.length) {
      throw new Error("SES provider does not support attachments");
    }

    const html = params.html ?? (params.react ? await render(params.react) : undefined);
    if (!html) throw new Error("SES email requires HTML content");

    const result = await this.client.send(
      new SendEmailCommand({
        // SES is the platform-managed sender. Camp-specific sender addresses are
        // supported only by configured email integrations such as SMTP.
        FromEmailAddress: `${this.fromName} <${this.fromAddress}>`,
        Destination: { ToAddresses: [params.to] },
        ...(params.replyTo ? { ReplyToAddresses: [params.replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: params.subject, Charset: "UTF-8" },
            Body: { Html: { Data: html, Charset: "UTF-8" } },
          },
        },
      }),
    );

    return { id: result.MessageId };
  }
}
