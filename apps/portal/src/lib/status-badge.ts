/**
 * Shared status/role badge helpers.
 *
 * Consolidates the badge color + label fallback logic that was previously
 * re-implemented in every admin feature (members, tickets, vehicle passes,
 * vendor payments, …). Feature modules declare their own status enums and
 * labels but source colors from {@link COMMON_STATUS_COLORS} and build their
 * resolvers with {@link createStatusColor} / {@link createStatusLabel} so the
 * fallback behavior stays identical everywhere.
 */

/** DaisyUI badge class returned when a status has no explicit color. */
export const BADGE_FALLBACK = "badge-ghost";

/** snake_case / kebab-case → Title Case. The universal label fallback. */
export function humanizeStatus(value: string): string {
  return value.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Canonical color for status tokens that recur across features. Keeping a
 * single source of truth means "paid", "active", and "approved" always render
 * with success styling regardless of which table renders them.
 */
export const COMMON_STATUS_COLORS = {
  active: "badge-success",
  approved: "badge-success",
  paid: "badge-success",
  completed: "badge-success",
  success: "badge-success",
  pending: "badge-warning",
  waitlisted: "badge-warning",
  overdue: "badge-error",
  rejected: "badge-error",
  failed: "badge-error",
  error: "badge-error",
  cancelled: "badge-ghost",
  canceled: "badge-ghost",
  registered: "badge-ghost",
  inactive: "badge-ghost",
  invite_sent: "badge-info",
  info: "badge-info",
} as const satisfies Record<string, string>;

/** Build a label resolver from a map, falling back to {@link humanizeStatus}. */
export function createStatusLabel<T extends string>(labels: Partial<Record<T, string>>): (value: string) => string {
  return (value) => labels[value as T] ?? humanizeStatus(value);
}

/**
 * Build a badge-class resolver from a map. Falsy values and unmapped keys
 * return {@link BADGE_FALLBACK} (or a supplied override).
 */
export function createStatusColor<T extends string>(
  colors: Partial<Record<T, string>>,
  fallback: string = BADGE_FALLBACK,
): (value: string | null | undefined) => string {
  return (value) => (value ? colors[value as T] || fallback : fallback);
}
