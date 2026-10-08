import { getRvDuesType } from "../contracts/dues";
import { isRvType, type ShelterType } from "../contracts/shelters";

export type DiscountType = "fixed" | "percent" | "set_price";

export function selectFeeTierName(shelterType: string | null, rvAmperage: number | null): string {
  if (shelterType && isRvType(shelterType as ShelterType) && rvAmperage) {
    return getRvDuesType(rvAmperage >= 50 ? 50 : 30);
  }

  return "base_dues";
}

export function isDiscountCurrentlyValid(input: {
  validFrom?: string | null;
  validUntil?: string | null;
  now?: Date;
}): boolean {
  const now = input.now ?? new Date();
  const validFrom = input.validFrom ? new Date(input.validFrom) : null;
  const validUntil = input.validUntil ? new Date(input.validUntil) : null;

  return (!validFrom || now >= validFrom) && (!validUntil || now <= validUntil);
}

export function calculateDiscountAmount(input: {
  baseAmount: number;
  discountType: string;
  discountValue: string | number;
}): number {
  const discountValue = Number(input.discountValue);

  switch (input.discountType) {
    case "fixed":
      return discountValue;
    case "percent":
      return input.baseAmount * (discountValue / 100);
    case "set_price":
      return Math.max(0, input.baseAmount - discountValue);
    default:
      return 0;
  }
}
