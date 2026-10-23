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
  tagline: "We make waffles, serve drinks, and throw epic morning dance parties!",
  description:
    "Waffles & House is a Burning Man theme camp where radical hospitality meets syrupy goodness. We're a community of self-reliant burners who come together to create unforgettable experiences on the playa.",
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
    name: "Waffolympics",
    day: "Friday",
    description: "Our epic waffle-themed competition of syrupy insanity. Participation is mandatory!",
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
      name: "Waffle Shift",
      duration: "3 hours total",
      description: "Help serve waffles to hungry burners",
    },
    {
      name: "Dinner Shift",
      duration: "Cooking OR serving/cleaning",
      description: "Help with our Thursday Fancy Camp Dinner",
    },
    {
      name: "Waffolympics",
      duration: "Friday",
      description: "Participate and support our legendary competition",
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

// ---------------------------------------------------------------------------
// Amenities
// ---------------------------------------------------------------------------

export const CAMP_AMENITIES = [
  { name: "Full power grid", icon: "zap" },
  { name: "Portos (cleaned every day!)", icon: "toilet" },
  { name: "Heated showers", icon: "shower-head" },
  { name: "RV/Trailer fresh water + black/gray water pumping", icon: "droplet" },
  { name: "Giant tent for waffles and dancing", icon: "tent" },
  { name: "Shaded camp lounge and dining area", icon: "umbrella" },
  { name: "Shade for tents/shift pods", icon: "sun" },
  { name: "Waffles & House swag", icon: "gift" },
  { name: "Chilly, our 40' refrigerated prep kitchen", icon: "refrigerator" },
  { name: "20' shipping container for year-round storage", icon: "container" },
] as const;

// ---------------------------------------------------------------------------
// Dues Tiers
// ---------------------------------------------------------------------------

export type DuesTier = "base" | "standard" | "supporter" | "patron";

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
    guideline: "If you fly first class or in a PJ, stay at the Four Seasons, etc.",
    description: "A patron-level contribution that significantly supports our scholarship program.",
  },
] as const;

export const DUES_INFO = {
  minAmount: 995,
  /** On-playa camp days used for per-day investment estimates on tier cards. */
  campDurationDays: 7,
  maxAmount: 3747,
  whatItCovers: [
    "Power for the entire camp",
    "Portos and daily cleaning",
    "Heated showers",
    "Camp meals",
    "All waffle mix and toppings",
    "Sound system",
    "Shade structures",
    "W&H swag",
    "Equipment storage and transport",
    "Infrastructure maintenance",
  ],
  nonprofitNote:
    "Waffles & House is a 501(c)(3) organization. Your camp investment above the Base Camp amount may be considered a tax-deductible donation to the extent allowed by law; consult your tax advisor. Proceeds support our scholarship program.",
  scholarshipNote:
    "If the Base Camp investment ($995) is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out!",
} as const;

// ---------------------------------------------------------------------------
// Camp Budget Transparency
// ---------------------------------------------------------------------------

export type CampBudgetCategory =
  | "power_fuel"
  | "storage_transport"
  | "portos_pumping"
  | "meal_plan"
  | "shade"
  | "equipment_purchases"
  | "equipment_rental"
  | "water"
  | "summer_camp_build"
  | "strike"
  | "sound"
  | "waffle_supplies"
  | "swag"
  | "leave_no_trace"
  | "kitchen_equipment"
  | "decoration"
  | "admin";

export interface CampBudgetLineItem {
  category: CampBudgetCategory;
  label: string;
  amount: number;
  pct: number;
  description: string;
}

export const CAMP_BUDGET_INFO = {
  year: 2026,
  expectedMemberCount: 45,
  baseContributionAmount: DUES_INFO.minAmount,
  lineItems: [
    {
      category: "power_fuel",
      label: "Power and fuel",
      amount: 14_400,
      pct: 15,
      description: "Generator fuel, power distribution, cabling, and electrical infrastructure.",
    },
    {
      category: "storage_transport",
      label: "Storage and transportation",
      amount: 13_500,
      pct: 15,
      description: "Container storage, trucking, fuel, and logistics between seasons.",
    },
    {
      category: "portos_pumping",
      label: "Portos and pumping",
      amount: 12_600,
      pct: 14,
      description: "Porto rentals, daily cleaning service, and RV/trailer waste pumping.",
    },
    {
      category: "meal_plan",
      label: "Meal plan",
      amount: 10_800,
      pct: 12,
      description: "Camp meals, kitchen staples, shared consumables, and dinner service.",
    },
    {
      category: "shade",
      label: "Shade",
      amount: 9_900,
      pct: 11,
      description: "Public shade structures, camp lounge coverage, and tent/shift pod shade.",
    },
    {
      category: "equipment_purchases",
      label: "Equipment and infrastructure purchases",
      amount: 6_300,
      pct: 7,
      description: "Camp infrastructure repair, replacement, tools, and safety gear.",
    },
    {
      category: "equipment_rental",
      label: "Equipment rental",
      amount: 5_400,
      pct: 6,
      description: "Generators, heavy equipment, and specialized gear rentals.",
    },
    {
      category: "water",
      label: "Water",
      amount: 3_600,
      pct: 4,
      description: "Fresh water delivery, storage tanks, and distribution systems.",
    },
    {
      category: "summer_camp_build",
      label: "Summer camp build",
      amount: 2_700,
      pct: 3,
      description: "Pre-playa construction, materials, and build week infrastructure.",
    },
    {
      category: "strike",
      label: "Strike",
      amount: 2_700,
      pct: 3,
      description: "Post-event breakdown, equipment storage prep, and container packing.",
    },
    {
      category: "sound",
      label: "Sound",
      amount: 1_800,
      pct: 2,
      description: "Morning dance party sound system, maintenance, and transport.",
    },
    {
      category: "waffle_supplies",
      label: "Waffle mix, syrup, and irons",
      amount: 1_800,
      pct: 2,
      description: "Waffle mix, syrup, toppings, irons, and serving supplies.",
    },
    {
      category: "swag",
      label: "Swag",
      amount: 1_800,
      pct: 2,
      description: "Member gifts, camp identifiers, and shared hospitality materials.",
    },
    {
      category: "leave_no_trace",
      label: "Leave no trace",
      amount: 900,
      pct: 1,
      description: "MOOP sweeps, trash disposal, recycling, and playa restoration.",
    },
    {
      category: "kitchen_equipment",
      label: "Kitchen equipment",
      amount: 900,
      pct: 1,
      description: "Chilly maintenance, prep surfaces, refrigeration, and cooking tools.",
    },
    {
      category: "decoration",
      label: "Decoration",
      amount: 900,
      pct: 1,
      description: "Camp decor, lighting, signage, and atmosphere elements.",
    },
    {
      category: "admin",
      label: "Admin",
      amount: 900,
      pct: 1,
      description: "Insurance, permits, fees, banking, and administrative costs.",
    },
  ],
  sourceNote:
    "Planning budget for member-facing camp investment transparency. Percentages are rounded and may not sum to exactly 100 due to rounding. Update annually.",
} as const satisfies {
  year: number;
  expectedMemberCount: number;
  baseContributionAmount: number;
  lineItems: readonly CampBudgetLineItem[];
  sourceNote: string;
};

export function getCampBudgetTotal(): number {
  return CAMP_BUDGET_INFO.lineItems.reduce((sum, item) => sum + item.amount, 0);
}

export function getCampBudgetCostPerMember(): number {
  if (CAMP_BUDGET_INFO.expectedMemberCount <= 0) {
    throw new Error("expectedMemberCount must be greater than 0");
  }
  return Math.ceil(getCampBudgetTotal() / CAMP_BUDGET_INFO.expectedMemberCount);
}

export function getCampBudgetBaseContributionGap(): number {
  return Math.max(
    0,
    getCampBudgetTotal() - CAMP_BUDGET_INFO.expectedMemberCount * CAMP_BUDGET_INFO.baseContributionAmount,
  );
}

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
    "On GiveButter, enter exactly the camp investment amount shown in Waffles & House above — add-ons and tips change the total.",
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

export function isTierAllowedForTransport(tier: DuesTier, transportMode: string | null | undefined): boolean {
  const minTier = getMinimumTierForTransport(transportMode);
  if (!minTier) return true;
  const minIndex = DUES_TIERS.findIndex((t) => t.id === minTier);
  const tierIndex = DUES_TIERS.findIndex((t) => t.id === tier);
  return tierIndex >= minIndex;
}
