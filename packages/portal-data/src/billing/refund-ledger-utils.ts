export function getPaymentTimestamp(paymentDate: string | null): number {
  const timestamp = paymentDate ? Date.parse(paymentDate) : 0;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function toCents(value: string | number | null): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
