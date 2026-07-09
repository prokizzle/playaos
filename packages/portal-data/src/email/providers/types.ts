import type { EmailAttachment } from "../client";

interface SendEmailBase {
  from: string;
  to: string;
  subject: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
}

/**
 * Send params carry EITHER a `react` element (normal send) OR pre-rendered `html`
 * (the retry executor re-sending stored content — PLA-801). The union requires exactly
 * one — "neither" (empty body) and "both" fail at compile time.
 */
export type SendEmailParams =
  | (SendEmailBase & { react: React.ReactElement; html?: never })
  | (SendEmailBase & { html: string; react?: never });

export interface SendEmailResult {
  id?: string;
}

export interface EmailProvider {
  readonly name: string;
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
}
