export function getRefundPaymentYear(paymentDate: string): number {
  return Number(paymentDate.slice(0, 4));
}
