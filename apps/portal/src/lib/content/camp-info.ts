/**
 * Camp information content constants
 *
 * Static marketing copy for camp overview, events, shifts, amenities, and dues tiers.
 * Used across the application, apply flow, and email templates.
 */

// ---------------------------------------------------------------------------
// Camp Overview
// ---------------------------------------------------------------------------

export const CAMP_OVERVIEW = {
  tagline: "A participatory community camp.",
  description: "We're a community who come together to create unforgettable shared experiences.",
} as const;

// ---------------------------------------------------------------------------
// Key Events
// ---------------------------------------------------------------------------

export const CAMP_EVENTS = [
  {
    name: "Camp Dinner",
    day: "Thursday",
    description: "Our legendary camp dinner where we dress up and feast together.",
  },
  {
    name: "Camp Games",
    day: "Friday",
    description: "Our epic camp competition. Participation is encouraged!",
  },
  {
    name: "Community Workshop",
    day: "Throughout the week",
    description: "An interactive workshop for the whole camp community.",
  },
] as const;

// ---------------------------------------------------------------------------
// Shift Expectations
// ---------------------------------------------------------------------------

export const SHIFT_EXPECTATIONS = {
  summary: "All camp members contribute to making the magic happen.",
  requirements: [
    {
      name: "Kitchen Shift",
      duration: "3 hours total",
      description: "Help with meal service",
    },
    {
      name: "Dinner Shift",
      duration: "Cooking OR serving/cleaning",
      description: "Help with our Thursday Camp Dinner",
    },
    {
      name: "Camp Games",
      duration: "Friday",
      description: "Participate and support our camp competition",
    },
    {
      name: "Strike",
      duration: "End of event",
      description: "Everyone helps break down camp — leave no trace!",
    },
  ],
  additionalWays: [
    "Arrive early and help build camp",
    "Stay later to help break down camp",
    "Ice runs",
    "Take compost to the compost area",
    "Camp cleanup sweeps",
    "Make friends with our amazing campmates!",
  ],
} as const;

/**
 * Shift expectations filtered by camp features. When offersMeals is false,
 * Kitchen Shift and Dinner Shift are excluded (camps that don't offer meals).
 */
export function getShiftExpectations(offersMeals: boolean): {
  summary: string;
  requirements: { name: string; duration: string; description: string }[];
  additionalWays: readonly string[];
} {
  const kitchenNames = ["Kitchen Shift", "Dinner Shift"];
  const requirements = offersMeals
    ? [...SHIFT_EXPECTATIONS.requirements]
    : SHIFT_EXPECTATIONS.requirements.filter((r) => !kitchenNames.includes(r.name));
  return {
    summary: SHIFT_EXPECTATIONS.summary,
    requirements,
    additionalWays: SHIFT_EXPECTATIONS.additionalWays,
  };
}

// ---------------------------------------------------------------------------
// Amenities
// ---------------------------------------------------------------------------

export const CAMP_AMENITIES = [
  { name: "Full power grid", icon: "zap" },
  { name: "Portos (cleaned every day!)", icon: "toilet" },
  { name: "Heated showers", icon: "shower-head" },
  { name: "RV/Trailer fresh water + black/gray water pumping", icon: "droplet" },
  { name: "Giant tent for meals and events", icon: "tent" },
  { name: "Shaded camp lounge and dining area", icon: "umbrella" },
  { name: "Shade for tents/shift pods", icon: "sun" },
  { name: "Camp swag", icon: "gift" },
  { name: "40' refrigerated prep kitchen", icon: "refrigerator" },
  { name: "20' shipping container for year-round storage", icon: "container" },
] as const;

// ---------------------------------------------------------------------------
// Dues Tiers (configurable via fee_tiers in DB; types and fallback list here)
// ---------------------------------------------------------------------------

/** Tier slug (e.g. base, standard). Configurable in fee_tiers; one or more tiers. */
export type DuesTier = string;

export interface DuesTierInfo {
  id: DuesTier;
  name: string;
  amount: number;
  guideline: string;
  description: string;
}

export const DUES_INFO = {
  whatItCovers: [
    "Power for the entire camp",
    "Portos and daily cleaning",
    "Heated showers",
    "Camp meals",
    "Community kitchen supplies",
    "Sound system",
    "Shade structures",
    "Camp swag",
    "Equipment storage and transport",
    "Infrastructure maintenance",
  ],
  nonprofitNote:
    "The camp is a 501(c)(3) organization. Any dues above the base amount are considered donations and go toward supporting our scholarship program.",
} as const;

// ---------------------------------------------------------------------------
// RV/Trailer Fees
// ---------------------------------------------------------------------------

export const RV_FEES = {
  description:
    "This one-time fee (split between you and everyone else in your RV/trailer) helps cover the extra cost of providing you with hookups to electricity, 3 fresh water tank refills, and 3 grey/black water pumps.",
  options: [
    {
      amps: 30,
      amount: 1500,
      description: "30 AMP RV/trailer hookup",
    },
    {
      amps: 50,
      amount: 2000,
      description: "50 AMP RV/trailer hookup",
    },
  ],
  warning:
    "You MUST check how many AMPs your RV/Trailer requires! We need to ensure we have the right cables and enough power for you.",
} as const;

// ---------------------------------------------------------------------------
// GiveButter Checkout Help
// ---------------------------------------------------------------------------

export const GIVEBUTTER_CHECKOUT_HELP = {
  title: "Before You Pay: Understanding Your Checkout",
  requiredLabel: "Required",
  optionalLabel: "Optional",
  steps: [
    "Your camp dues amount is pre-set based on the tier you selected above — that's all you need to pay.",
    'GiveButter may show an optional "Platform Tip" — you can set this to $0 if you prefer.',
    "Any additional donation line items are optional and can be removed.",
  ],
  rvNote: "If you have an RV/trailer, your hookup fee is a separate required charge shown in the RV section above.",
  scholarshipReminder: "Don't forget to enter your promo code at checkout to apply your scholarship discount.",
} as const;

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

/**
 * Look up a tier by id within a caller-supplied list (e.g. from `getDuesTiers(year, orgId)`).
 * The static `DUES_TIERS` list has been removed — tiers are configured per-org in `fee_tiers`.
 */
export function getDuesTierById(id: DuesTier, tiers: DuesTierInfo[]): DuesTierInfo | undefined {
  return tiers.find((tier) => tier.id === id);
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

// ---------------------------------------------------------------------------
// Transport → Dues Tier Restrictions
// ---------------------------------------------------------------------------

export const AIR_TRANSPORT_MODES = ["burner_air", "private_plane"] as const;

/**
 * Phase 2 gap (PLA-673 follow-up): the minimum-tier slug for air transport is
 * hardcoded to "supporter". A per-org admin config (e.g. `fee_tiers.minForAir`)
 * should replace this so camps with their own tier names can set the floor.
 */
export function getMinimumTierForTransport(transportMode: string | null | undefined): DuesTier | null {
  if (transportMode && (AIR_TRANSPORT_MODES as readonly string[]).includes(transportMode)) {
    return "supporter";
  }
  return null;
}

/**
 * Phase 1 behavior: when `getMinimumTierForTransport(transportMode)` returns a
 * slug not present in `tiers`, the floor is unenforceable for this camp's tier
 * configuration and the function returns true (no restriction). This is
 * intentional — a camp without the "supporter" slug effectively opts out of
 * the air-transport floor. Phase 2 (PLA-673 follow-up) will replace the
 * hardcoded slug with per-org config so the floor is always enforceable.
 *
 * @param tier - Selected tier slug
 * @param transportMode - From member_camp_years
 * @param tiers - Tier list from `getDuesTiers(year, orgId)`; used to order tiers by amount
 */
export function isTierAllowedForTransport(
  tier: DuesTier,
  transportMode: string | null | undefined,
  tiers: DuesTierInfo[],
): boolean {
  const minTier = getMinimumTierForTransport(transportMode);
  if (!minTier) return true;
  const minIndex = tiers.findIndex((t) => t.id === minTier);
  if (minIndex === -1) {
    // Observability: minimum-tier slug is not configured for this camp so the
    // floor can't be enforced. Surfaces in server logs (Vercel) and browser
    // dev console for client callers; no PII included.
    // biome-ignore lint/suspicious/noConsole: server-side observability
    console.warn("[portal][dues-tier-floor]", {
      transportMode,
      minimumSlug: minTier,
      availableSlugs: tiers.map((t) => t.id),
    });
    return true;
  }
  const tierIndex = tiers.findIndex((t) => t.id === tier);
  return tierIndex >= minIndex;
}
