import nodemailer, { type Transporter } from "nodemailer";

import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

export interface SmtpCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

/**
 * nodemailer's defaults are 2 min to connect and 10 min of socket inactivity, so a camp's slow or
 * silent SMTP server could hold a send and its connection for minutes. These make nodemailer give
 * up on such a server. Inactivity timeouts cannot bound a whole send, so the retry executor also
 * caps each send at `RETRY_SEND_TIMEOUT_MS`.
 */
export const SMTP_TIMEOUTS_MS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

export class SmtpProvider implements EmailProvider {
  readonly name = "smtp";
  private transport: Transporter;

  constructor(creds: SmtpCredentials) {
    this.transport = nodemailer.createTransport({
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      auth: { user: creds.user, pass: creds.pass },
      ...SMTP_TIMEOUTS_MS,
    });
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = params.react ? renderToStaticMarkup(params.react) : params.html;
    if (!html) throw new Error("sendEmail requires either `react` or `html`");
    const result = await this.transport.sendMail({
      from: params.from,
      to: params.to,
      subject: params.subject,
      html,
      ...(params.replyTo && { replyTo: params.replyTo }),
      ...(params.attachments && {
        attachments: params.attachments.map((a) => ({
          filename: a.filename,
          content: a.content,
          ...(a.contentType && { contentType: a.contentType }),
        })),
      }),
    });
    return { id: result.messageId };
  }
}
