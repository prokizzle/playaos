export interface DeliveryFilterParams {
  status?: string;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  q?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar date in `YYYY-MM-DD` form (rejects e.g. 2026-02-31). */
function isRealCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // A rolled-over value (Feb 31 → Mar 3) won't round-trip to the same parts.
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Turn `YYYY-MM-DD` range params into inclusive ISO-UTC day boundaries. The end
 * date is pushed to the last millisecond of the day so a `to` filter is
 * inclusive (avoids the off-by-one where `to=2026-06-23` drops that whole day).
 * Boundaries are UTC: the filter is an internal ops tool over `updated_at`
 * (timestamptz), so day edges are UTC, not the viewer's local timezone.
 * Malformed or impossible dates are ignored rather than producing an invalid
 * SQL timestamp bound.
 */
export function parseDateBoundaries(from?: string, to?: string): { fromIso?: string; toIso?: string } {
  return {
    fromIso: from && isRealCalendarDate(from) ? `${from}T00:00:00.000Z` : undefined,
    toIso: to && isRealCalendarDate(to) ? `${to}T23:59:59.999Z` : undefined,
  };
}

/**
 * Build the delivery-dashboard querystring: keeps `status`, includes any
 * non-empty filter values, and omits `page` (so changing a filter resets to
 * page 1). Empty/whitespace values are dropped.
 */
export function buildDeliveryQuery(params: DeliveryFilterParams): string {
  const sp = new URLSearchParams();
  const status = params.status?.trim();
  const from = params.from?.trim();
  const to = params.to?.trim();
  const q = params.q?.trim();
  if (status) sp.set("status", status);
  if (from) sp.set("from", from);
  if (to) sp.set("to", to);
  if (q) sp.set("q", q);
  return sp.toString();
}
