import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, feeTiers, pricingWindows } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { and, eq, gte, lte } from "drizzle-orm";

import { applyUserFeeAssignment, updateUserFees } from "./fee-assignment-updater";
import type { CalculatedMemberFees } from "./fee-calculator-types";
import { calculateDiscountAmount, isDiscountCurrentlyValid, selectFeeTierName } from "./fee-calculator-utils";

export { applyUserFeeAssignment, updateUserFees };
export async function calculateMemberFees(
  _memberId: string,
  shelterType: string | null,
  rvAmperage: number | null,
  discountCode: string | null,
  paymentDate: Date = new Date(),
  options?: { orgId?: string },
): Promise<CalculatedMemberFees> {
  const orgId = options?.orgId ?? (await getDefaultOrgId());
  const year = paymentDate.getFullYear();

  const tierName = selectFeeTierName(shelterType, rvAmperage);

  const tier = await dbAdmin.query.feeTiers.findFirst({
    where: and(
      eq(feeTiers.name, tierName),
      eq(feeTiers.year, year),
      eq(feeTiers.isActive, true),
      eq(feeTiers.orgId, orgId),
    ),
  });

  if (!tier) {
    throw new Error(`Fee tier not found: ${tierName} for year ${year}`);
  }

  const window = await dbAdmin.query.pricingWindows.findFirst({
    where: and(
      eq(pricingWindows.feeTierId, tier.id),
      lte(pricingWindows.startsAt, paymentDate.toISOString()),
      gte(pricingWindows.endsAt, paymentDate.toISOString()),
      eq(pricingWindows.orgId, orgId),
    ),
  });

  let baseAmount = Number(tier.amount);
  let pricingWindowName = "Default";

  if (window) {
    baseAmount = Number(window.baseAmount);
    pricingWindowName = window.name;
  }

  let discountAmount = 0;
  let discountCodeId: string | null = null;

  if (discountCode) {
    const discount = await dbAdmin.query.discountCodes.findFirst({
      where: and(
        eq(discountCodes.code, discountCode.toUpperCase()),
        eq(discountCodes.year, year),
        eq(discountCodes.isActive, true),
        eq(discountCodes.orgId, orgId),
      ),
    });

    if (discount) {
      const applies = discount.appliesTo === null || discount.appliesTo.includes(tierName);
      const underLimit = discount.maxUses === null || (discount.currentUses ?? 0) < discount.maxUses;

      const inDateRange = isDiscountCurrentlyValid({
        validFrom: discount.validFrom,
        validUntil: discount.validUntil,
      });

      if (applies && underLimit && inDateRange) {
        discountCodeId = discount.id;
        discountAmount = calculateDiscountAmount({
          baseAmount,
          discountType: discount.discountType,
          discountValue: discount.discountValue,
        });
      }
    }
  }

  const finalAmount = Math.max(0, baseAmount - discountAmount);

  return {
    feeTierId: tier.id,
    tierName: tier.displayName,
    baseAmount,
    discountAmount,
    finalAmount,
    pricingWindow: pricingWindowName,
    discountCodeId,
  };
}

export const updateMemberFees = updateUserFees;
