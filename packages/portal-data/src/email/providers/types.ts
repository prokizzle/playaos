import type { EmailAttachment } from "../client";

interface SendEmailBase {
  from: string;
  to: string;
  subject: string;
  replyTo?: string;
  idempotencyKey?: string;
  attachments?: EmailAttachment[];
  /** Bounded dispatch callers abort queued work and provider I/O through this signal. */
  signal?: AbortSignal;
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

/**
 * The provider refused the request outright (an HTTP 4xx other than 409), so nothing was sent.
 * Callers that hold a send-once claim can release it; any other failure may still have been
 * accepted and must be treated as uncertain.
 */
export class EmailRejectedError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "EmailRejectedError";
  }
}

/** Map a provider's `{ statusCode, message }` error to a definite rejection or a plain error. */
export function providerError(error: { message: string; statusCode?: number | null }): Error {
  const status = error.statusCode ?? null;
  // 409 is Resend's concurrent-idempotent-request answer: another send with this key is in flight.
  if (status !== null && status >= 400 && status < 500 && status !== 409)
    return new EmailRejectedError(error.message, status);
  return new Error(error.message);
}

export interface EmailProvider {
  readonly name: string;
  /** Provider-enforced key retention. Absence means a durable send-once claim is required. */
  readonly idempotencyWindowMs?: number;
  /** Shared queue cannot represent this provider configuration; use the direct/retry path. */
  readonly requiresDirectSend?: boolean;
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
}
