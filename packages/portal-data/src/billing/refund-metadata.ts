import type { RefundMetadata } from "./refund-ledger-types";
import { isRecord } from "./refund-ledger-utils";

export function parseRefundMetadata(rawWebhookData: unknown): RefundMetadata | null {
  if (!isRecord(rawWebhookData)) {
    return null;
  }

  return {
    refund: rawWebhookData.refund === true,
    void: rawWebhookData.void === true,
    manual: rawWebhookData.manual === true,
    original_payment_id:
      typeof rawWebhookData.original_payment_id === "string" ? rawWebhookData.original_payment_id : undefined,
    member_id: typeof rawWebhookData.member_id === "string" ? rawWebhookData.member_id : undefined,
    reason: typeof rawWebhookData.reason === "string" ? rawWebhookData.reason : undefined,
    notes: typeof rawWebhookData.notes === "string" ? rawWebhookData.notes : undefined,
  };
}
