export class ReceivingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
/** An explicit configuration problem requires operator repair; transport errors must remain retryable. */
export class EmailConfigurationError extends ReceivingError {
  constructor(message: string) {
    super(message, 503);
  }
}
interface ReceivedEmailMetadata {
  provider: "ses" | "resend";
  messageId: string;
  from: string;
  recipients: string[];
  subject: string;
}
export type ReceivedEmail = ReceivedEmailMetadata &
  ({ body: string; loadBody?: never } | { loadBody: () => Promise<string>; body?: never });
export interface ReceivingAdapter {
  receive(raw: string, headers: Headers, credentials: Record<string, unknown>): Promise<ReceivedEmail | null>;
}
