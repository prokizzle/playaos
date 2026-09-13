import { z } from "zod";

import { type DustjunkieAppOptions, fetchDustjunkieEntity } from "./client";
import { DustjunkieResponseError } from "./errors";
import { isStepThroughModel } from "./format";
import {
  catalogRentalPriceForType,
  computeCheckoutTotals,
  type DustjunkieCatalogBikeType,
  type DustjunkieDeliveryType,
  rentalPriceForType,
} from "./pricing";

/**
 * A "Bike" record from DustJunkie. `getBookableCatalog` counts a record toward a
 * catalog option when it is not `active: false`, its `bike_type` is one of the fixed
 * options (`test_item` rows are internal payment tests and never count), and its
 * `inventory_pool` matches the delivery mode, is `both`, or is empty. It is "ready"
 * when `status` is also "ready to ride". Price falls back to the type's list price
 * when `rental_price` is missing.
 *
 * `camp_id` is deliberately NOT filtered: DustJunkie's official booking page counts
 * those rows too, and the catalog mirrors it (parity, pinned by bikes.test.ts).
 */
export const dustjunkieBikeSchema = z
  .object({
    id: z.string(),
    bike_id: z.string().nullish(),
    bike_type: z.string().nullish(),
    model: z.string().nullish(),
    make: z.string().nullish(),
    color: z.string().nullish(),
    rental_price: z.number().nullish(),
    status: z.string().nullish(),
    camp_id: z.string().nullish(),
    active: z.boolean().nullish(),
    inventory_pool: z.string().nullish(),
    frame_style: z.string().nullish(),
  })
  .passthrough();

export type DustjunkieBike = z.infer<typeof dustjunkieBikeSchema>;

const dustjunkieBikesResponseSchema = z.array(dustjunkieBikeSchema);

/** Frame preference DustJunkie records on a reservation request. */
export type DustjunkieFramePreference = "standard" | "step-through";

/**
 * A bookable bike option from DustJunkie's fixed public catalog.
 * Availability is counted by bike_type within the selected inventory pool,
 * matching DustJunkie's booking bundle. Some customer-facing options share the
 * same bike_type, so they intentionally show the same ready/totalCount counts.
 */
export interface BikeCatalogItem {
  /** Grouping key + customer-facing label (the bike's model). */
  model: string;
  /** Underlying bike_type — drives the deposit + the reservation request payload. */
  bikeType: string;
  /** Frame preference sent with a request for this option, derived from the model name. */
  framePreference: DustjunkieFramePreference;
  /** Per-rental price (rental_price). */
  price: number;
  /** Refundable security deposit for this bike_type. */
  deposit: number;
  /** Transport fee for the requested delivery mode (0 for individual pickup). */
  transportFee: number;
  /** Display estimate: price + deposit + transportFee. DustJunkie derives the amount it charges. */
  estimatedTotal: number;
  /** Inventory COUNT: bikes of this bike_type tracked in the delivery pool, any status. */
  totalCount: number;
  /** Inventory count of those bikes that are ready to ride. */
  ready: number;
}

const READY_STATUS = "ready to ride";
const EXCLUDED_TYPES = new Set(["test_item"]);
const DEFAULT_CATALOG_DELIVERY: DustjunkieDeliveryType = "camp_delivery";

const DUSTJUNKIE_CATALOG_OPTIONS = [
  { model: "Premium 2 Seater Playa Cruiser", bikeType: "premium_2_seater" },
  { model: "Premium Playa Chopper", bikeType: "premium_chopper" },
  { model: "Ultimate Playa E-Trike", bikeType: "e_trike" },
  { model: "Premium Easy Step-Through E-Bike", bikeType: "folding_electric" },
  { model: "Classic Electric Playa Cruiser (Standard Frame)", bikeType: "ebike" },
  { model: "Classic Electric Playa Cruiser (Step-Through Frame)", bikeType: "ebike" },
  { model: "Single Speed Cruiser (Aluminum)", bikeType: "pedal_bike" },
  { model: "Step-Thru Playa Cruiser (Aluminum)", bikeType: "pedal_bike" },
] as const satisfies readonly { model: string; bikeType: DustjunkieCatalogBikeType }[];

const deliveryMatches = (bike: DustjunkieBike, delivery: DustjunkieDeliveryType): boolean =>
  bike.inventory_pool === delivery || bike.inventory_pool === "both" || !bike.inventory_pool;

const priceForBike = (bike: DustjunkieBike): number | null =>
  typeof bike.rental_price === "number" ? bike.rental_price : rentalPriceForType(bike.bike_type ?? "");

const isAvailableForOption = (
  bike: DustjunkieBike,
  option: (typeof DUSTJUNKIE_CATALOG_OPTIONS)[number],
  delivery: DustjunkieDeliveryType,
): boolean =>
  bike.active !== false &&
  bike.bike_type === option.bikeType &&
  bike.status?.toLowerCase() === READY_STATUS &&
  deliveryMatches(bike, delivery);

const isTrackedForOption = (
  bike: DustjunkieBike,
  option: (typeof DUSTJUNKIE_CATALOG_OPTIONS)[number],
  delivery: DustjunkieDeliveryType,
): boolean => bike.active !== false && bike.bike_type === option.bikeType && deliveryMatches(bike, delivery);

/**
 * Build the fixed DustJunkie booking catalog for the selected delivery pool.
 * The live app exposes stable customer-facing option labels, then computes
 * availability by bike_type + inventory_pool rather than by individual model.
 */
export const getBookableCatalog = (
  bikes: DustjunkieBike[],
  delivery: DustjunkieDeliveryType = DEFAULT_CATALOG_DELIVERY,
): BikeCatalogItem[] => {
  return DUSTJUNKIE_CATALOG_OPTIONS.filter((option) => !EXCLUDED_TYPES.has(option.bikeType)).map((option) => {
    const matching = bikes.filter((bike) => isTrackedForOption(bike, option, delivery));
    const ready = matching.filter((bike) => isAvailableForOption(bike, option, delivery)).length;
    const livePrices = matching.map((bike) => priceForBike(bike)).filter((price): price is number => price !== null);
    const price = livePrices.length > 0 ? Math.min(...livePrices) : catalogRentalPriceForType(option.bikeType);
    const totals = computeCheckoutTotals(price, option.bikeType, delivery);
    return {
      model: option.model,
      bikeType: option.bikeType,
      framePreference: isStepThroughModel(option.model) ? "step-through" : "standard",
      price,
      deposit: totals.securityDeposit,
      transportFee: totals.transportFee,
      estimatedTotal: totals.total,
      totalCount: matching.length,
      ready,
    };
  });
};

/** Fetch + aggregate the bookable bike catalog from the camp's DustJunkie app. */
export const getDustjunkieCatalog = async (
  config: DustjunkieAppOptions,
  delivery: DustjunkieDeliveryType = DEFAULT_CATALOG_DELIVERY,
): Promise<BikeCatalogItem[]> => {
  const raw = await fetchDustjunkieEntity("Bike", { sort: "bike_id", limit: "1000" }, { appId: config.appId });
  // safeParse so vendor drift is a typed vendor failure (502), not an opaque ZodError.
  const parsed = dustjunkieBikesResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DustjunkieResponseError("DustJunkie returned an unexpected Bike response");
  }
  return getBookableCatalog(parsed.data, delivery);
};
