/**
 * T-shirt size order for headcount and logistics totals.
 *
 * Source of truth: `PROFILE_SHIRT_SIZES` in packages/ui/src/profile-options.ts, the sizes members pick
 * from. portal-data must not depend on the UI package, so this copies its order. Update both together.
 */
export const SHIRT_SIZE_RANK: readonly string[] = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

function sizeRank(size: string | null): number {
  const rank = size == null ? -1 : SHIRT_SIZE_RANK.indexOf(size);
  return rank === -1 ? SHIRT_SIZE_RANK.length : rank;
}

/**
 * Rows in size order (XS..3XL), then any unknown or missing size, alphabetically. Matches the legacy
 * `tshirt_size_totals` view; the event view sorts alphabetically, which puts "2XL" first. Returns a
 * new array and leaves the input unchanged.
 */
export function sortBySizeRank<T extends { size: string | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || (a.size ?? "").localeCompare(b.size ?? ""));
}
