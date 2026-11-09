import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, events, feeTiers, pricingWindows } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, gte, isNull, lte, type SQL } from "drizzle-orm";

import { applyUserFeeAssignment, EVENT_DISCOUNT_REFUSED, updateUserFees } from "./fee-assignment-updater";
import type { CalculatedMemberFees } from "./fee-calculator-types";
import { calculateDiscountAmount, isDiscountCurrentlyValid, selectFeeTierName } from "./fee-calculator-utils";
import {
  FEE_TIER_NOT_FOUND,
  type FeeScope,
  FeeTierNotFoundError,
  isFeeTierNotFoundError,
  legacyUnscopedClockYearScope,
} from "./fee-scope";

export {
  applyUserFeeAssignment,
  FEE_TIER_NOT_FOUND,
  type FeeScope,
  FeeTierNotFoundError,
  isFeeTierNotFoundError,
  updateUserFees,
};

/** An event's tiers by `event_id`; an annual year's tiers are `event_id IS NULL` for that year. */
function tierScopeWhere(scope: FeeScope): SQL {
  if (scope.eventId) return eq(feeTiers.eventId, scope.eventId);
  if (scope.year === null) throw new ValidationError("Annual fee scope requires a year");
  return and(isNull(feeTiers.eventId), eq(feeTiers.year, scope.year)) as SQL;
}

/** A client that can read: the global `dbAdmin`, or a caller's transaction. */
type FeeReadClient = Pick<typeof dbAdmin, "query">;

async function eventName(client: FeeReadClient, orgId: string, eventId: string): Promise<string | null> {
  const event = await client.query.events.findFirst({
    where: and(eq(events.id, eventId), eq(events.orgId, orgId)),
    columns: { name: true },
  });
  return event?.name ?? null;
}

/**
 * Fee for a member in `options.scope` (ADR-132): an event's tier by `event_id`, or the annual
 * year's tier. `paymentDate` only picks the pricing window. A call without `scope` takes the legacy
 * clock-year path (`legacyUnscopedClockYearScope`), kept only for api/member/shelter. A missing tier
 * throws `FeeTierNotFoundError` (match it with `isFeeTierNotFoundError`). A caller inside a
 * transaction passes it as `options.client`, so the lookups do not check out a second connection
 * (context/knowledge/anti-patterns/global-client-inside-transaction.md).
 */
export async function calculateMemberFees(
  _memberId: string,
  shelterType: string | null,
  rvAmperage: number | null,
  discountCode: string | null,
  paymentDate: Date = new Date(),
  options: { orgId: string; scope?: FeeScope; client?: FeeReadClient },
): Promise<CalculatedMemberFees> {
  const { orgId, client = dbAdmin } = options;
  const scope = options.scope ?? legacyUnscopedClockYearScope(paymentDate);
  if (scope.eventId && discountCode) throw new ValidationError(EVENT_DISCOUNT_REFUSED);

  const tierName = selectFeeTierName(shelterType, rvAmperage);

  const tier = await client.query.feeTiers.findFirst({
    where: and(
      eq(feeTiers.name, tierName),
      tierScopeWhere(scope),
      eq(feeTiers.isActive, true),
      eq(feeTiers.orgId, orgId),
    ),
  });

  if (!tier) {
    throw new FeeTierNotFoundError(
      tierName,
      scope,
      scope.eventId ? await eventName(client, orgId, scope.eventId) : null,
    );
  }

  const window = await client.query.pricingWindows.findFirst({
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

  if (discountCode && scope.year !== null) {
    const discount = await client.query.discountCodes.findFirst({
      where: and(
        eq(discountCodes.code, discountCode.toUpperCase()),
        eq(discountCodes.year, scope.year),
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
