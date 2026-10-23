interface PaymentUpsertInput {
  /** Null for a payer with no profile — a public donor (payments.user_id is nullable). */
  payerId: string | null;
  transactionId: string;
  amount: number;
  method: string;
  status: string;
  createdAt: string;
}

export const shouldSkipLineItem = (item: { type: string; subtype?: string | null }): boolean =>
  item.type === "fee" || item.type === "coverage" || item.subtype === "processing_fee";

export const buildPaymentUpsertInput = (input: PaymentUpsertInput) => ({
  user_id: input.payerId,
  givebutter_transaction_id: input.transactionId,
  amount: input.amount,
  payment_method: input.method,
  payment_status: input.status,
  payment_date: input.createdAt,
});

export const collectRecipientIds = (duesRows: Array<{ user_id: string | null }>, payerId: string): string[] => {
  const ids = [...new Set(duesRows.map((row) => row.user_id).filter(Boolean))] as string[];
  if (!ids.includes(payerId)) ids.push(payerId);
  return ids;
};

export const computeTotalDiscount = <T extends { discount?: number | null }>(lineItems: T[]): number =>
  lineItems.reduce((sum, item) => sum + (item.discount || 0), 0);

export const collectNeedsPaidByBackfillIds = <T extends { id: string; user_id: string | null }>(
  rows: T[],
  payerId: string,
): string[] => rows.filter((row) => row.user_id && row.user_id !== payerId).map((row) => row.id);

export const isDonationOnlyLineItems = <T extends { description: string }>(
  lineItems: T[],
  categorize: (description: string) => string,
): boolean => lineItems.length > 0 && lineItems.every((item) => categorize(item.description) === "donation");
