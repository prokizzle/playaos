/** Keyed forwarding retries must never outlive Resend's 24-hour idempotency window. */
export function keyedEmailOptions(
  message: Record<string, unknown>,
  apiKey: string | undefined,
  now = Date.now(),
) {
  const key = typeof message.idempotencyKey === "string"
    ? message.idempotencyKey
    : undefined;
  if (!key) {
    if (message.emailType === "interview_reply_forward") {
      throw new Error("Application reply forwarding requires a stable idempotency key");
    }
    return undefined;
  }
  if (
    !apiKey || typeof message.sendBefore !== "string" ||
    !Number.isFinite(Date.parse(message.sendBefore)) ||
    now >= Date.parse(message.sendBefore)
  ) {
    throw new Error(
      "Idempotent email requires Resend and an unexpired send deadline; reconcile via DLQ",
    );
  }
  return key;
}
