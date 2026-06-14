export interface CalculatedMemberFees {
  feeTierId: string;
  tierName: string;
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  pricingWindow: string;
  discountCodeId: string | null;
}
