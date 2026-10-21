import { Resend } from "resend";
import { z } from "zod";

import { enqueueResend } from "../resend-client";
import { formatFromAddress } from "./from-address";
import { type EmailProvider, providerError, type SendEmailParams, type SendEmailResult } from "./types";

export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  readonly idempotencyWindowMs = 24 * 60 * 60 * 1000;
  private client: Resend;
  readonly requiresDirectSend: boolean;
  private readonly configuredFrom?: string;

  constructor(apiKey: string, sender?: { fromAddress: string; fromName?: string }) {
    if (!z.string().trim().min(1).safeParse(apiKey).success) throw new Error("Invalid Resend credentials");
    this.client = new Resend(apiKey);
    this.requiresDirectSend = sender !== undefined;
    if (sender) {
      const parsed = z
        .object({
          fromAddress: z.string().email(),
          fromName: z
            .string()
            .regex(/^[^\r\n]*$/)
            .optional(),
        })
        .safeParse(sender);
      if (!parsed.success) throw new Error("Invalid Resend sender configuration");
      this.configuredFrom = formatFromAddress(parsed.data.fromName ?? "", parsed.data.fromAddress);
    }
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() => {
      params.signal?.throwIfAborted();
      return this.client.emails.send(
        {
          from: this.configuredFrom ?? params.from,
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
        ...(params.idempotencyKey || params.signal
          ? [
              {
                ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
                ...(params.signal ? { signal: params.signal } : {}),
              },
            ]
          : []),
      );
    });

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
          from: this.configuredFrom ?? params.from,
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
