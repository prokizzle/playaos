import type { EmailAttachment } from "@/lib/email/client";

export interface SendEmailParams {
  from: string;
  to: string;
  subject: string;
  react: React.ReactElement;
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  id?: string;
}

export interface EmailProvider {
  readonly name: string;
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
}
