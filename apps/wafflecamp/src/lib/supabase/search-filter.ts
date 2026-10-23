/**
 * Builders for PostgREST search filters over user-supplied text.
 *
 * `.or()` takes a logic tree, not bound parameters: `,` separates branches and
 * `;` is a syntax error, so interpolating raw input either breaks the parse
 * (PGRST100 — WAFFLES-ADMIN-8Z / 8V) or appends attacker-chosen conditions to
 * the OR group. Quoting the operand keeps user text inside the value, which is
 * why every search filter must be built here rather than by template literal.
 */

/** Escape the characters that would terminate a quoted PostgREST value. */
function escapePostgrestQuotedValue(value: string): string {
  // Backslash first, so the escapes added below aren't escaped again.
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Escape a value for use inside a quoted `ilike` pattern.
 *
 * `%` and `_` are also escaped: a user typing them means the literal character,
 * not a wildcard.
 */
export function escapePostgrestIlikePattern(value: string): string {
  return escapePostgrestQuotedValue(value).replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Build an `or()` filter matching `value` as a substring of any of `columns`.
 *
 * @example
 * query.or(buildIlikeOrFilter(["name", "email"], search))
 */
export function buildIlikeOrFilter(columns: readonly string[], value: string): string {
  const escaped = escapePostgrestIlikePattern(value);
  return columns.map((column) => `${column}.ilike."%${escaped}%"`).join(",");
}

/**
 * Columns a member search matches on. Shared so the admin API route, the portal
 * server action and the photo export can't drift apart on what "search" means.
 */
export const MEMBER_SEARCH_COLUMNS = ["name", "email"] as const;
