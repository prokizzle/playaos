/**
 * App-derived data passed to Pay Dues block components (option B).
 * Used for conditional rendering and dynamic content (tiers, scholarship, etc.).
 */

import type { DuesTier, DuesTierInfo } from "@/lib/content";
import type { WidgetConfig } from "@/lib/contracts";
import type { PlayaosBackend } from "@/lib/playaos/flag";

export interface PayDuesBlocksAppData {
  userId: string;
  hasPaidBaseDues: boolean;
  profile: { selected_dues_tier: string | null; transport_mode: string | null } | null;
  selectedTier: DuesTierInfo | null;
  /** Smart default: saved tier if it exists, otherwise 'standard' (or minTier if minTier > standard). */
  initialTier: DuesTier;
  scholarship: { discount_amount: number; promo_code: string } | null;
  hasRV: boolean;
  widgets: WidgetConfig[];
  minTier: DuesTier | null;
  minTierReason: string | undefined;
  /** In-flight (unsettled) payment, e.g. an ACH transfer still clearing. Null when none. */
  pendingPayment: { amount: number; paymentMethod: string | null } | null;
  /** Server-resolved `globalBackend()`, forwarded to the Givebutter widget. */
  backend: PlayaosBackend;
}
