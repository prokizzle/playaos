/**
 * App-derived data passed to Pay Dues block components (option B).
 * Used for conditional rendering and dynamic content (tiers, scholarship, etc.).
 */

import type { DuesTier, DuesTierInfo } from "@/lib/content";
import type { WidgetConfig } from "@/lib/contracts";

export interface PayDuesBlocksAppData {
  userId: string;
  hasPaidBaseDues: boolean;
  profile: { selected_dues_tier: string | null; transport_mode: string | null } | null;
  selectedTier: DuesTierInfo | null;
  /** Configurable tiers from fee_tiers (DB); used by tier selector and blocks. */
  tiers: DuesTierInfo[];
  scholarship: { discount_amount: number; promo_code: string } | null;
  hasRV: boolean;
  widgets: WidgetConfig[];
  minTier: DuesTier | null;
  minTierReason: string | undefined;
}
