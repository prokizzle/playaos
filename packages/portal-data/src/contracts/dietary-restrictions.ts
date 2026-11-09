/** The one stored spelling of "no dietary restrictions". */
export const NO_DIETARY_RESTRICTIONS = "None";

/**
 * A member's dietary answer as stored: trimmed, without blanks, and without case-insensitive
 * duplicates (the first spelling wins). "None" is an answer: it satisfies the required-profile gate,
 * so every spelling of it is kept as the single canonical "None". It is dropped only when the member
 * also lists a real restriction. The kitchen allergy views ignore "none" in any case when reading
 * (playa-0i3qp.11.47), so the stored "None" never counts as an allergy.
 */
export function normalizeDietaryRestrictions(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const restrictions: string[] = [];
  let answeredNone = false;
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (trimmed === "" || seen.has(key)) continue;
    seen.add(key);
    if (key === "none") answeredNone = true;
    else restrictions.push(trimmed);
  }
  if (restrictions.length > 0) return restrictions;
  return answeredNone ? [NO_DIETARY_RESTRICTIONS] : [];
}
