interface RefundMetadata {
  refund?: boolean;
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

interface RefundablePaymentAccumulator {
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

function getPaymentTimestamp(paymentDate: string | null): number {
  const timestamp = paymentDate ? Date.parse(paymentDate) : 0;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function toCents(value: string | number | null): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
}

function centsToAmount(cents: number): number {
  return cents / 100;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseRefundMetadata(rawWebhookData: unknown): RefundMetadata | null {
  if (!isRecord(rawWebhookData)) {
    return null;
  }

  return {
    refund: rawWebhookData.refund === true,
    original_payment_id:
      typeof rawWebhookData.original_payment_id === "string" ? rawWebhookData.original_payment_id : undefined,
    member_id: typeof rawWebhookData.member_id === "string" ? rawWebhookData.member_id : undefined,
    reason: typeof rawWebhookData.reason === "string" ? rawWebhookData.reason : undefined,
    notes: typeof rawWebhookData.notes === "string" ? rawWebhookData.notes : undefined,
  };
}

export function buildRefundablePaymentOptions(rows: RefundLedgerRow[]): RefundablePaymentOption[] {
  const originals = new Map<string, RefundablePaymentAccumulator>();
  const refundedTotals = new Map<string, number>();
  const legacyRefundTotals = new Map<string, number>();

  for (const row of rows) {
    if (!row.memberId) {
      continue;
    }

    const totalCents = toCents(row.total);
    if (!Number.isFinite(totalCents)) {
      continue;
    }

    const metadata = parseRefundMetadata(row.rawWebhookData);
    if (totalCents < 0 && row.paymentStatus === "succeeded" && metadata?.refund) {
      const refundAmountCents = Math.abs(totalCents);

      if (metadata.original_payment_id) {
        const refundKey = `${row.memberId}:${metadata.original_payment_id}`;
        refundedTotals.set(refundKey, (refundedTotals.get(refundKey) ?? 0) + refundAmountCents);
      } else {
        legacyRefundTotals.set(row.memberId, (legacyRefundTotals.get(row.memberId) ?? 0) + refundAmountCents);
      }

      continue;
    }

    if (totalCents <= 0 || row.paymentStatus !== "succeeded") {
      continue;
    }

    const optionKey = `${row.memberId}:${row.paymentId}`;
    const existing = originals.get(optionKey);

    if (existing) {
      existing.originalAmountCents += totalCents;
      continue;
    }

    originals.set(optionKey, {
      paymentId: row.paymentId,
      memberId: row.memberId,
      description: row.description?.trim() || "Payment",
      paymentDate: row.paymentDate,
      paymentMethod: row.paymentMethod,
      payerName: row.payerName,
      originalAmountCents: totalCents,
      refundedAmountCents: 0,
      remainingRefundableCents: totalCents,
    });
  }

  const options = [...originals.values()]
    .map((option) => {
      const refundedAmountCents = refundedTotals.get(`${option.memberId}:${option.paymentId}`) ?? 0;
      return {
        ...option,
        refundedAmountCents,
        remainingRefundableCents: Math.max(0, option.originalAmountCents - refundedAmountCents),
      };
    })
    .sort((left, right) => {
      return getPaymentTimestamp(right.paymentDate) - getPaymentTimestamp(left.paymentDate);
    });

  for (const [memberId, legacyRefundTotal] of legacyRefundTotals) {
    let remainingLegacyRefundCents = legacyRefundTotal;

    for (const option of options) {
      if (option.memberId !== memberId || remainingLegacyRefundCents <= 0) {
        continue;
      }

      const appliedRefundCents = Math.min(option.remainingRefundableCents, remainingLegacyRefundCents);
      option.refundedAmountCents += appliedRefundCents;
      option.remainingRefundableCents -= appliedRefundCents;
      remainingLegacyRefundCents -= appliedRefundCents;
    }
  }

  return options
    .filter((option) => option.remainingRefundableCents > 0)
    .map((option) => ({
      paymentId: option.paymentId,
      memberId: option.memberId,
      description: option.description,
      paymentDate: option.paymentDate,
      paymentMethod: option.paymentMethod,
      payerName: option.payerName,
      originalAmount: centsToAmount(option.originalAmountCents),
      refundedAmount: centsToAmount(option.refundedAmountCents),
      remainingRefundable: centsToAmount(option.remainingRefundableCents),
    }));
}
