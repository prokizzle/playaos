/**
 * Authoritative DustJunkie rental pricing, mirrored from the DustJunkie booking
 * app's own `create-checkout` flow. Kept in lockstep so the admin "Reserve"
 * action charges members the exact amounts DustJunkie's public booking page
 * does — the deposit/fee values are not exposed by any DustJunkie API, so they
 * are encoded here from the source of truth.
 *
 * Total charged = bikePrice (rental_price) + securityDeposit + transportFee.
 * The security deposit is refundable; it is keyed by bike_type, not model.
 */

/** Refundable security deposit per bike, keyed by bike_type. */
export const SECURITY_DEPOSIT_BY_TYPE: Readonly<Record<string, number>> = {
  ebike: 300,
  pedal_bike: 50,
  premium_2_seater: 600,
  premium_chopper: 600,
  folding_electric: 400,
  e_trike: 500,
};

/** Fallback deposit for any bike_type not in the map above. */
export const DEFAULT_SECURITY_DEPOSIT = 150;

/**
 * DustJunkie's public booking UI falls back to these prices when Bike rows do
 * not include `rental_price`. As of July 2026 the live Bike rows omit prices.
 */
export const DUSTJUNKIE_CATALOG_BIKE_TYPES = [
  "premium_2_seater",
  "premium_chopper",
  "e_trike",
  "folding_electric",
  "ebike",
  "pedal_bike",
] as const;

export type DustjunkieCatalogBikeType = (typeof DUSTJUNKIE_CATALOG_BIKE_TYPES)[number];

export const DUSTJUNKIE_RENTAL_PRICE_BY_TYPE: Readonly<Record<DustjunkieCatalogBikeType, number>> = {
  ebike: 599.99,
  pedal_bike: 170,
  premium_2_seater: 1299,
  premium_chopper: 999,
  folding_electric: 999,
  e_trike: 1199.99,
};

/** Authoritative fallback price for a fixed catalog option — compile-time keyed to catalog bike types. */
export const catalogRentalPriceForType = (bikeType: DustjunkieCatalogBikeType): number =>
  DUSTJUNKIE_RENTAL_PRICE_BY_TYPE[bikeType];

const isCatalogBikeType = (bikeType: string): bikeType is DustjunkieCatalogBikeType =>
  (DUSTJUNKIE_CATALOG_BIKE_TYPES as readonly string[]).includes(bikeType);

export const rentalPriceForType = (bikeType: string): number | null =>
  isCatalogBikeType(bikeType) ? DUSTJUNKIE_RENTAL_PRICE_BY_TYPE[bikeType] : null;

/** Flat camp-delivery transport fee; in-camp/individual pickup is free. */
export const DUSTJUNKIE_DELIVERY_FEE = 39.99;

export type DustjunkieDeliveryType = "individual_pickup" | "camp_delivery";

export const securityDepositForType = (bikeType: string): number =>
  SECURITY_DEPOSIT_BY_TYPE[bikeType] ?? DEFAULT_SECURITY_DEPOSIT;

export const transportFeeForDelivery = (delivery: DustjunkieDeliveryType): number =>
  delivery === "camp_delivery" ? DUSTJUNKIE_DELIVERY_FEE : 0;

export interface CheckoutTotals {
  bikePrice: number;
  securityDeposit: number;
  transportFee: number;
  total: number;
}

/** Compute the line items + grand total for a single-bike checkout. */
export const computeCheckoutTotals = (
  bikePrice: number,
  bikeType: string,
  delivery: DustjunkieDeliveryType,
): CheckoutTotals => {
  const securityDeposit = securityDepositForType(bikeType);
  const transportFee = transportFeeForDelivery(delivery);
  return { bikePrice, securityDeposit, transportFee, total: bikePrice + securityDeposit + transportFee };
};
