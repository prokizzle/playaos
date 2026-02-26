/**
 * Configurable dues tiers from fee_tiers (DB).
 * Use for pay-dues flow and admin; falls back to static DUES_TIERS when no tiers exist for the year.
 */

import { createClient } from "@/lib/supabase/server";
import { DUES_TIERS, type DuesTierInfo } from "@/lib/content";

const RV_TIER_NAMES = ["rv_30amp", "rv_50amp"];

/**
 * Fetches active dues tiers for a year from fee_tiers (excludes RV add-on tiers).
 * Returns fallback DUES_TIERS when DB has no dues tiers for the year.
 */
export async function getDuesTiers(year: number): Promise<DuesTierInfo[]> {
  const supabase = await createClient();
  const { data: raw } = await (supabase as any)
    .from("fee_tiers")
    .select("id, name, display_name, amount, guideline, description")
    .eq("year", year)
    .eq("is_active", true)
    .order("amount", { ascending: true });

  type FeeTierRow = { name: string; display_name: string | null; amount: number; guideline?: string | null; description?: string | null };
  const rows = (raw as FeeTierRow[] | null)?.filter((r) => !RV_TIER_NAMES.includes(r.name)) ?? [];
  if (!rows.length) {
    return [...DUES_TIERS];
  }

  return rows.map((r) => ({
    id: r.name,
    name: r.display_name ?? r.name,
    amount: Number(r.amount),
    guideline: r.guideline ?? "",
    description: r.description ?? "",
  }));
}
