import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { render } from "react-email";
import { z } from "zod";

import { formatFromAddress } from "./from-address";
import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

const sesCredentialsSchema = z.object({
  region: z.string().trim().min(1).optional(),
  fromName: z.string().optional(),
  fromAddress: z.string().email().optional(),
  configurationSetName: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  credentials: z
    .object({
      accessKeyId: z.string().min(1),
      secretAccessKey: z.string().min(1),
      sessionToken: z.string().min(1).optional(),
    })
    .optional(),
});

export type SesCredentials = z.infer<typeof sesCredentialsSchema>;

/** Default managed identity when a camp has not configured its own SES sender. */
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
  readonly requiresDirectSend: boolean;
  private readonly client: SESv2Client;
  private readonly configurationSetName?: string;
  readonly fromAddress: string;
  readonly fromName: string;

  constructor(
    credentials: SesCredentials = {},
    options: { configuredIntegration?: boolean; maxAttempts?: number } = {},
  ) {
    const parsed = sesCredentialsSchema.safeParse(credentials);
    if (!parsed.success) throw new Error("Invalid SES configuration");
    const config = parsed.data;
    this.requiresDirectSend =
      options.configuredIntegration === true ||
      config.fromAddress !== undefined ||
      config.credentials !== undefined ||
      config.region !== undefined ||
      config.configurationSetName !== undefined;
    this.configurationSetName = config.configurationSetName;
    this.fromAddress = config.fromAddress ?? SES_FROM_ADDRESS;
    this.fromName = normalizeFromName(config.fromName);
    this.client = new SESv2Client({
      ...(options.maxAttempts === undefined ? {} : { maxAttempts: options.maxAttempts }),
      ...(config.credentials ? { credentials: config.credentials } : {}),
      region: config.region ?? process.env.AWS_REGION ?? "us-east-1",
      requestHandler: new NodeHttpHandler({ ...SES_REQUEST_TIMEOUTS_MS }),
    });
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    params.signal?.throwIfAborted();
    if (params.attachments?.length) {
      throw new Error("SES provider does not support attachments");
    }

    const html = params.html ?? (params.react ? await render(params.react) : undefined);
    if (!html) throw new Error("SES email requires HTML content");

    const result = await this.client.send(
      new SendEmailCommand({
        // Use only the privileged integration's sender, never a per-message override.
        // AWS must verify the identity and authorize this principal to send as it.
        FromEmailAddress: formatFromAddress(this.fromName, this.fromAddress, { encodeNonAscii: true }),
        Destination: { ToAddresses: [params.to] },
        ...(this.configurationSetName ? { ConfigurationSetName: this.configurationSetName } : {}),
        ...(params.replyTo ? { ReplyToAddresses: [params.replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: params.subject, Charset: "UTF-8" },
            Body: { Html: { Data: html, Charset: "UTF-8" } },
          },
        },
      }),
      ...(params.signal ? [{ abortSignal: params.signal }] : []),
    );

    return { id: result.MessageId };
  }
}
