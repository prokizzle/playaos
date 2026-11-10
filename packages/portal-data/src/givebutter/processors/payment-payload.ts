import type { GivebutterPaymentPayload } from "./process-payment";

/**
 * Narrow a verified webhook body (or a stored payment's raw data, playa-0i3qp.11.69) to a
 * transaction.succeeded payload. It validates every field the processor reads: an unsound predicate
 * would let a malformed but signed payload through and 500-loop on the missing fields.
 */
export function isGivebutterPaymentPayload(value: unknown): value is GivebutterPaymentPayload {
  if (typeof value !== "object" || value === null) return false;
  if ((value as { event?: unknown }).event !== "transaction.succeeded") return false;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  return (
    !!data &&
    typeof data.id === "string" &&
    typeof data.email === "string" &&
    typeof data.created_at === "string" &&
    !Number.isNaN(Date.parse(data.created_at)) &&
    typeof data.amount === "number" &&
    typeof data.payment_method === "string" &&
    typeof data.status === "string"
  );
}
