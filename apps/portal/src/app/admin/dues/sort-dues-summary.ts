/**
 * Display order for the admin dues "Revenue by Dues Type" table (PLA-217 / WAFW-256):
 * base tiers first, then RV fees, then donations, then other.
 */
const DUES_SUMMARY_SORT_ORDER: readonly string[] = [
  "base_dues",
  "standard_dues",
  "supporter_dues",
  "patron_dues",
  "rv_30amp",
  "rv_50amp",
  "donation",
  "other",
];

const ORDER_INDEX = new Map(DUES_SUMMARY_SORT_ORDER.map((type, index) => [type, index]));

export interface SortableDuesSummaryRow {
  duesType: string | null;
}

export function sortDuesSummaryRows<T extends SortableDuesSummaryRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const ai = ORDER_INDEX.get(a.duesType ?? "") ?? Number.MAX_SAFE_INTEGER;
    const bi = ORDER_INDEX.get(b.duesType ?? "") ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    const an = a.duesType;
    const bn = b.duesType;
    if (an == null && bn == null) return 0;
    if (an == null) return 1;
    if (bn == null) return -1;
    return an.localeCompare(bn);
  });
}
