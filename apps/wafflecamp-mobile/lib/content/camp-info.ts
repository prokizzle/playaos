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
  tagline: 'We make waffles, serve drinks, and throw epic morning dance parties!',
  description:
    "Waffles & House is a Burning Man theme camp where radical hospitality meets syrupy goodness. We're a community of self-reliant burners who come together to create unforgettable experiences on the playa.",
} as const;

// ---------------------------------------------------------------------------
// Key Events
// ---------------------------------------------------------------------------

export const CAMP_EVENTS = [
  {
    name: 'Fancy Camp Dinner',
    day: 'Thursday',
    description: 'Our legendary camp dinner where we dress up and feast together.',
  },
  {
    name: 'Waffolympics',
    day: 'Friday',
    description:
      'Our epic waffle-themed competition of syrupy insanity. Participation is mandatory!',
  },
  {
    name: "L'eggo your Ego",
    day: 'Throughout the week',
    description: 'Drop your ego in the box and watch it burn at the Temple.',
  },
] as const;

// ---------------------------------------------------------------------------
// Shift Expectations
// ---------------------------------------------------------------------------

export const SHIFT_EXPECTATIONS = {
  summary: 'All camp members contribute to making the magic happen.',
  requirements: [
    {
      name: 'Waffle Shift',
      duration: '3 hours total',
      description: 'Help serve waffles to hungry burners',
    },
    {
      name: 'Dinner Shift',
      duration: 'Cooking OR serving/cleaning',
      description: 'Help with our Thursday Fancy Camp Dinner',
    },
    {
      name: 'Waffolympics',
      duration: 'Friday',
      description: 'Participate and support our legendary competition',
    },
    {
      name: 'Strike',
      duration: 'End of event',
      description: 'Everyone helps break down camp — leave no trace!',
    },
  ],
} as const;

// ---------------------------------------------------------------------------
// Amenities
// ---------------------------------------------------------------------------

export const CAMP_AMENITIES = [
  { name: 'Full power grid', icon: 'bolt.fill' },
  { name: 'Portos (cleaned every day!)', icon: 'toilet.fill' },
  { name: 'Heated showers', icon: 'shower.fill' },
  { name: 'RV/Trailer fresh water + black/gray water pumping', icon: 'drop.fill' },
  { name: 'Giant tent for waffles and dancing', icon: 'tent.fill' },
  { name: 'Shaded camp lounge and dining area', icon: 'umbrella.fill' },
  { name: 'Shade for tents/shift pods', icon: 'sun.max.fill' },
  { name: 'Waffles & House swag', icon: 'gift.fill' },
  { name: "Chilly, our 40' refrigerated prep kitchen", icon: 'refrigerator.fill' },
  { name: "20' shipping container for year-round storage", icon: 'shippingbox.fill' },
] as const;

// ---------------------------------------------------------------------------
// Dues Tiers
// ---------------------------------------------------------------------------

export type DuesTier = 'base' | 'standard' | 'supporter' | 'patron';

export interface DuesTierInfo {
  id: DuesTier;
  name: string;
  amount: number;
  guideline: string;
  description: string;
}

export const DUES_TIERS: DuesTierInfo[] = [
  {
    id: 'base',
    name: 'The Classic Golden Waffle',
    amount: 995,
    guideline: "(Waffles & House's Base Dues)",
    description:
      'When you travel, do you fly Coach? Do you stay at places like the Days Inn, Travel Lodge, or Super 8?',
  },
  {
    id: 'standard',
    name: 'The Whipped Cream Dream',
    amount: 1747,
    guideline: "(Waffles & House's Base Dues + a sweet donation towards our Scholarship Fund)",
    description:
      'Do you occasionally fly Premium Economy? Do you stay at places like the Courtyard, Hampton, or Fairfield Inn?',
  },
  {
    id: 'supporter',
    name: 'The Smothered and Covered',
    amount: 2747,
    guideline:
      "(Waffles & House's Base Dues + a donation dripping in generosity towards our Scholarship Fund)",
    description:
      'Do you fly Business Class? Are you flying into the airport on playa? Having your RV/Trailer delivered on playa? Do you stay at places like the W, Hilton, Hyatt, or Marriott?',
  },
  {
    id: 'patron',
    name: 'The ALL-STAR Special',
    amount: 3747,
    guideline:
      "(Waffles & House's Base Dues + an ALL-STAR sized donation towards our Scholarship Fund)",
    description:
      'Do you fly First Class or Private? Do you stay at places like the Four Seasons, Ritz, Waldorf, or Mandarin?',
  },
] as const;

// ---------------------------------------------------------------------------
// Transport-Mode Tier Restrictions
// ---------------------------------------------------------------------------

export const AIR_TRANSPORT_MODES = ['burner_air', 'private_plane'] as const;

export function getMinimumTierForTransport(
  transportMode: string | null | undefined,
): DuesTier | null {
  if (transportMode && (AIR_TRANSPORT_MODES as readonly string[]).includes(transportMode)) {
    return 'supporter';
  }
  return null;
}

export function isTierAllowedForTransport(
  tier: DuesTier,
  transportMode: string | null | undefined,
): boolean {
  const minTier = getMinimumTierForTransport(transportMode);
  if (!minTier) return true;
  const minIndex = DUES_TIERS.findIndex((t) => t.id === minTier);
  const tierIndex = DUES_TIERS.findIndex((t) => t.id === tier);
  return tierIndex >= minIndex;
}

// ---------------------------------------------------------------------------
// Dues Info
// ---------------------------------------------------------------------------

export const DUES_INFO = {
  minAmount: 995,
  maxAmount: 3747,
  whatItCovers: [
    'Power for the entire camp',
    'Portos and daily cleaning',
    'Heated showers',
    'Camp meals',
    'All waffle mix and toppings',
    'Sound system',
    'Shade structures',
    'W&H swag',
    'Equipment storage and transport',
    'Infrastructure maintenance',
  ],
  nonprofitNote:
    'Waffles & House is a 501(c)(3) organization. Any dues above the base amount are considered donations and go toward supporting our scholarship program.',
  scholarshipNote:
    "If $995 is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out!",
} as const;

// ---------------------------------------------------------------------------
// GiveButter Checkout Help
// ---------------------------------------------------------------------------

export const GIVEBUTTER_CHECKOUT_HELP = {
  title: 'Before You Pay: Understanding Your Checkout',
  steps: [
    "Your camp dues amount is pre-set based on the tier you selected above — that's all you need to pay.",
    'GiveButter may show an optional "Platform Tip" — you can set this to $0 if you prefer.',
    'Any additional donation line items are optional and can be removed.',
  ],
  scholarshipReminder:
    "Don't forget to enter your promo code at checkout to apply your scholarship discount.",
} as const;
