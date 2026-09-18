/**
 * Cell formatters for the SheetDB unified export (PLA-1187).
 *
 * Ported verbatim from waffles-admin's
 * `src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.selectors.ts`
 * so the exported tabs stay byte-identical to the ones Waffles has been syncing.
 * A boolean becomes "Yes"/"No" rather than "true"/"false" because the Google
 * Sheet columns are read by humans.
 */

/** Format one cell for a sheet. `null`/`undefined`/`NaN`/`Infinity` become "". */
export function strCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  return String(v);
}

/** Join an array cell with "; " — the separator Waffles' sheets were written with. */
export function joinList(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.length === 0 ? "" : v.join("; ");
  return String(v);
}
