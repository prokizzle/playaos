export interface RefundMetadata {
  refund?: boolean;
  /** A void of a mistaken manual payment (playa-0i3qp.11.78): a reversal like a refund, no money returned. */
  void?: boolean;
  manual?: boolean;
  original_payment_id?: string;
  member_id?: string;
  reason?: string;
  notes?: string;
}

export interface RefundLedgerRow {
  paymentId: string;
  memberId: string | null;
  description: string | null;
  total: string | number | null;
  paymentDate: string | null;
  paymentMethod: string | null;
  paymentStatus: string | null;
  rawWebhookData: unknown;
  payerName: string | null;
}

export interface RefundablePaymentOption {
  paymentId: string;
  memberId: string;
  description: string;
  paymentDate: string | null;
  paymentMethod: string | null;
  payerName: string | null;
  originalAmount: number;
  refundedAmount: number;
  remainingRefundable: number;
}

export interface RefundablePaymentAccumulator {
  paymentId: string;
  memberId: string;
  description: string;
  paymentDate: string | null;
  paymentMethod: string | null;
  payerName: string | null;
  originalAmountCents: number;
  refundedAmountCents: number;
  remainingRefundableCents: number;
}
