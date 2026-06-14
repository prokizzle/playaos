/**
 * Email service adapter — per-camp configurable.
 *
 * Default: SES (platform-managed, uses verified playaos.app domain).
 * Override: Resend (camp provides own API key via org-settings in DynamoDB).
 *
 * Env vars:
 *   - SES_FROM_ADDRESS: default sender (e.g. "noreply@playaos.app")
 *   - SES_FROM_NAME: default sender name (e.g. "PlayaOS")
 *   - AWS_REGION: SES region (defaults to us-east-1)
 */

import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

import { getOrgSettings } from "./dynamodb";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SendEmailParams {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  replyTo?: string;
}

export interface BulkEmailEntry {
  to: string;
  subject: string;
  html: string;
}

export type SendEmailResult = { success: true; messageId: string } | { success: false; error: string };

export type BulkEmailResult = { success: true; sent: number; failed: number } | { success: false; error: string };

export interface EmailProvider {
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
  sendBulkEmails(params: { emails: BulkEmailEntry[] }): Promise<BulkEmailResult>;
}

// ---------------------------------------------------------------------------
// SES Implementation (default)
// ---------------------------------------------------------------------------

const DEFAULT_FROM_ADDRESS = process.env.SES_FROM_ADDRESS ?? "noreply@playaos.app";
const DEFAULT_FROM_NAME = process.env.SES_FROM_NAME ?? "PlayaOS";
const REGION = process.env.AWS_REGION ?? "us-east-1";

let sesClient: SESv2Client | null = null;

function getSesClient(): SESv2Client {
  if (!sesClient) {
    sesClient = new SESv2Client({ region: REGION });
  }
  return sesClient;
}

function formatFrom(name: string | undefined, address: string | undefined): string {
  const addr = address ?? DEFAULT_FROM_ADDRESS;
  const nm = name ?? DEFAULT_FROM_NAME;
  return `${nm} <${addr}>`;
}

class SESEmailProvider implements EmailProvider {
  private fromAddress: string;
  private fromName: string;

  constructor(fromAddress?: string, fromName?: string) {
    this.fromAddress = fromAddress ?? DEFAULT_FROM_ADDRESS;
    this.fromName = fromName ?? DEFAULT_FROM_NAME;
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const ses = getSesClient();
    const toAddresses = Array.isArray(params.to) ? params.to : [params.to];
    const from = params.from ?? formatFrom(this.fromName, this.fromAddress);

    try {
      const command = new SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: toAddresses },
        ReplyToAddresses: params.replyTo ? [params.replyTo] : undefined,
        Content: {
          Simple: {
            Subject: { Data: params.subject, Charset: "UTF-8" },
            Body: {
              Html: { Data: params.html, Charset: "UTF-8" },
            },
          },
        },
      });

      const result = await ses.send(command);
      return { success: true, messageId: result.MessageId ?? "unknown" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "SES send failed";
      return { success: false, error: message };
    }
  }

  async sendBulkEmails(params: { emails: BulkEmailEntry[] }): Promise<BulkEmailResult> {
    // SESv2 SendBulkEmail requires a template. For non-templated emails,
    // send individually and aggregate results.
    let sent = 0;
    let failed = 0;

    for (const email of params.emails) {
      const result = await this.sendEmail({
        to: email.to,
        subject: email.subject,
        html: email.html,
      });
      if (result.success) {
        sent++;
      } else {
        failed++;
      }
    }

    return { success: true, sent, failed };
  }
}

// ---------------------------------------------------------------------------
// Resend Implementation (per-camp override)
// ---------------------------------------------------------------------------

class ResendEmailProvider implements EmailProvider {
  private apiKey: string;
  private fromAddress: string;
  private fromName: string;

  constructor(apiKey: string, fromAddress?: string, fromName?: string) {
    this.apiKey = apiKey;
    this.fromAddress = fromAddress ?? DEFAULT_FROM_ADDRESS;
    this.fromName = fromName ?? DEFAULT_FROM_NAME;
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const toAddresses = Array.isArray(params.to) ? params.to : [params.to];
    const from = params.from ?? formatFrom(this.fromName, this.fromAddress);

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          from,
          to: toAddresses,
          subject: params.subject,
          html: params.html,
          reply_to: params.replyTo,
        }),
      });

      if (!response.ok) {
        const _body = await response.text();
        return { success: false, error: `Resend API error: ${response.status}` };
      }

      const result = (await response.json()) as { id?: string };
      return { success: true, messageId: result.id ?? "unknown" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Resend send failed";
      return { success: false, error: message };
    }
  }

  async sendBulkEmails(params: { emails: BulkEmailEntry[] }): Promise<BulkEmailResult> {
    // Resend batch API: POST /emails/batch
    try {
      const from = formatFrom(this.fromName, this.fromAddress);
      const payload = params.emails.map((e) => ({
        from,
        to: [e.to],
        subject: e.subject,
        html: e.html,
      }));

      const response = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const _body = await response.text();
        return { success: false, error: `Resend Batch API error: ${response.status}` };
      }

      const result = (await response.json()) as { data?: Array<{ id: string }> };
      const sent = result.data?.length ?? params.emails.length;
      return { success: true, sent, failed: params.emails.length - sent };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Resend batch send failed";
      return { success: false, error: message };
    }
  }
}

// ---------------------------------------------------------------------------
// Factory — reads org config from DynamoDB
// ---------------------------------------------------------------------------

/** Cache provider instances per orgId for the lifetime of a Lambda invocation */
const providerCache = new Map<string, EmailProvider>();

export async function getEmailProvider(orgId: string): Promise<EmailProvider> {
  const cached = providerCache.get(orgId);
  if (cached) return cached;

  const settings = await getOrgSettings(orgId);

  let provider: EmailProvider;
  if (settings?.resendApiKey) {
    provider = new ResendEmailProvider(settings.resendApiKey, settings.emailFromAddress, settings.emailFromName);
  } else {
    provider = new SESEmailProvider(settings?.emailFromAddress, settings?.emailFromName);
  }

  providerCache.set(orgId, provider);
  return provider;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Send an email using the org's configured provider (SES or Resend).
 * Never throws — returns a result object.
 */
export async function sendEmail(orgId: string, params: SendEmailParams): Promise<SendEmailResult> {
  try {
    const provider = await getEmailProvider(orgId);
    return provider.sendEmail(params);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown email error";
    return { success: false, error: message };
  }
}

/**
 * Send bulk emails using the org's configured provider (SES or Resend).
 * Never throws — returns an aggregate result.
 */
export async function sendBulkEmails(orgId: string, params: { emails: BulkEmailEntry[] }): Promise<BulkEmailResult> {
  try {
    const provider = await getEmailProvider(orgId);
    return provider.sendBulkEmails(params);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown bulk email error";
    return { success: false, error: message };
  }
}
