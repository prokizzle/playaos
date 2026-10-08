import { Resend } from "resend";

import { enqueueResend } from "../resend-client";
import { type EmailProvider, providerError, type SendEmailParams, type SendEmailResult } from "./types";

export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() =>
      this.client.emails.send(
        {
          from: params.from,
          to: params.to,
          subject: params.subject,
          ...(params.react ? { react: params.react } : { html: params.html }),
          // `replyTo`, NOT `reply_to`. The resend v6 SDK declares `replyTo` on its send options
          // and builds the wire payload itself (`reply_to: payload.replyTo`); a `reply_to` key is
          // simply unknown to it and dropped, so the Reply-To header was never set. TypeScript
          // does flag this as TS2561 when written as a plain property — the conditional spread is
          // what hid it.
          ...(params.replyTo && { replyTo: params.replyTo }),
          ...(params.attachments && { attachments: params.attachments }),
        },
        ...(params.idempotencyKey ? [{ idempotencyKey: params.idempotencyKey }] : []),
      ),
    );

    if (error) throw providerError(error);
    return { id: data?.id };
  }

  async sendTemplate(params: {
    from: string;
    to: string;
    subject: string;
    templateId: string;
    variables?: Record<string, string | number>;
    replyTo?: string;
    idempotencyKey?: string;
  }): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() =>
      this.client.emails.send(
        {
          from: params.from,
          to: params.to,
          subject: params.subject,
          template: {
            id: params.templateId,
            ...(params.variables && { variables: params.variables }),
          },
          // `replyTo`, NOT `reply_to`. The resend v6 SDK declares `replyTo` on its send options
          // and builds the wire payload itself (`reply_to: payload.replyTo`); a `reply_to` key is
          // simply unknown to it and dropped, so the Reply-To header was never set. TypeScript
          // does flag this as TS2561 when written as a plain property — the conditional spread is
          // what hid it.
          ...(params.replyTo && { replyTo: params.replyTo }),
        },
        ...(params.idempotencyKey ? [{ idempotencyKey: params.idempotencyKey }] : []),
      ),
    );

    if (error) throw providerError(error);
    return { id: data?.id };
  }
}
