import { Resend } from "resend";

import { enqueueResend } from "../resend-client";
import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() =>
      this.client.emails.send({
        from: params.from,
        to: params.to,
        subject: params.subject,
        ...(params.react ? { react: params.react } : { html: params.html }),
        ...(params.replyTo && { reply_to: params.replyTo }),
        ...(params.attachments && { attachments: params.attachments }),
      }),
    );

    if (error) throw new Error(error.message);
    return { id: data?.id };
  }

  async sendTemplate(params: {
    from: string;
    to: string;
    subject: string;
    templateId: string;
    variables?: Record<string, string | number>;
    replyTo?: string;
  }): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() =>
      this.client.emails.send({
        from: params.from,
        to: params.to,
        subject: params.subject,
        template: {
          id: params.templateId,
          ...(params.variables && { variables: params.variables }),
        },
        ...(params.replyTo && { reply_to: params.replyTo }),
      }),
    );

    if (error) throw new Error(error.message);
    return { id: data?.id };
  }
}
