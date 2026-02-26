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
  tagline: "A participatory Burning Man theme camp.",
  description:
    "We're a community of self-reliant burners who come together to create unforgettable experiences on the playa.",
} as const;

// ---------------------------------------------------------------------------
// Key Events
// ---------------------------------------------------------------------------

export const CAMP_EVENTS = [
  {
    name: "Fancy Camp Dinner",
    day: "Thursday",
    description: "Our legendary camp dinner where we dress up and feast together.",
  },
  {
    name: "Camp Games",
    day: "Friday",
    description: "Our epic camp competition. Participation is encouraged!",
  },
  {
    name: "L'eggo your Ego",
    day: "Throughout the week",
    description: "Drop your ego in the box and watch it burn at the Temple.",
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
      description: "Help with our Thursday Fancy Camp Dinner",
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
    "Come to the playa early and help build camp",
    "Stay later to help break down camp",
    "Ice runs",
    "Take compost to the compost camp",
    "MOOP sweeps",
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
  { name: "Chilly, our 40' refrigerated prep kitchen", icon: "refrigerator" },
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

export const DUES_TIERS: DuesTierInfo[] = [
  {
    id: "base",
    name: "Base",
    amount: 995,
    guideline: "If you fly economy",
    description: "The minimum contribution to cover your share of camp infrastructure.",
  },
  {
    id: "standard",
    name: "Standard",
    amount: 1747,
    guideline: "If you fly premium economy, or if you're paying for an RV/trailer delivered on playa",
    description: "A comfortable contribution that helps cover camp costs with a little extra for community needs.",
  },
  {
    id: "supporter",
    name: "Supporter",
    amount: 2747,
    guideline: "If you fly business class, or are flying in/out of the playa",
    description: "A generous contribution that helps subsidize scholarships for campmates in need.",
  },
  {
    id: "patron",
    name: "Patron",
    amount: 3747,
    guideline: "If you fly first class or in a PJ, stay at the 4 Seasons, etc.",
    description: "A patron-level contribution that significantly supports our scholarship program.",
  },
] as const;

export const DUES_INFO = {
  minAmount: 995,
  maxAmount: 3747,
  whatItCovers: [
    "Power for the entire camp",
    "Portos and daily cleaning",
    "Heated showers",
    "Camp meals",
    "All waffle mix and toppings",
    "Sound system",
    "Shade structures",
    "Camp swag",
    "Equipment storage and transport",
    "Infrastructure maintenance",
  ],
  nonprofitNote:
    "The camp is a 501(c)(3) organization. Any dues above the base amount are considered donations and go toward supporting our scholarship program.",
  scholarshipNote:
    "If $995 is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out!",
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

export function getDuesTierById(id: DuesTier): DuesTierInfo | undefined {
  return DUES_TIERS.find((tier) => tier.id === id);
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

export function getMinimumTierForTransport(transportMode: string | null | undefined): DuesTier | null {
  if (transportMode && (AIR_TRANSPORT_MODES as readonly string[]).includes(transportMode)) {
    return "supporter";
  }
  return null;
}

/**
 * @param tier - Selected tier slug
 * @param transportMode - From member_camp_years
 * @param tiers - Optional tier list (e.g. from getDuesTiers); when omitted uses DUES_TIERS for ordering
 */
export function isTierAllowedForTransport(
  tier: DuesTier,
  transportMode: string | null | undefined,
  tiers: DuesTierInfo[] = DUES_TIERS,
): boolean {
  const minTier = getMinimumTierForTransport(transportMode);
  if (!minTier) return true;
  const minIndex = tiers.findIndex((t) => t.id === minTier);
  const tierIndex = tiers.findIndex((t) => t.id === tier);
  return tierIndex >= minIndex;
}
