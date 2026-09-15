import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { render } from "react-email";

import { formatFromAddress } from "./from-address";
import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

interface SesCredentials {
  region?: string;
  fromName?: string;
}

/** The PlayaOS-managed SES identity. SES sends every message from this address. */
export const SES_FROM_ADDRESS = "info@playaos.app";
const DEFAULT_FROM_NAME = "PlayaOS";

/**
 * Connection and request timeouts for the SES client, so a hung SES call fails rather than holding
 * its caller. The SDK retries a timed-out attempt, so one send can take a few times this.
 */
export const SES_REQUEST_TIMEOUTS_MS = { connectionTimeout: 5_000, requestTimeout: 15_000 } as const;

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
    this.client = new SESv2Client({
      region: credentials.region ?? process.env.AWS_REGION ?? "us-east-1",
      requestHandler: new NodeHttpHandler({ ...SES_REQUEST_TIMEOUTS_MS }),
    });
    this.fromAddress = SES_FROM_ADDRESS;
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
        // supported only by configured email integrations such as SMTP. SES needs a
        // non-ASCII display name as RFC 2047 encoded words.
        FromEmailAddress: formatFromAddress(this.fromName, this.fromAddress, { encodeNonAscii: true }),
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
