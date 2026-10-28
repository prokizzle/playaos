/**
 * The canonical 8-4-4-4-12 hex form. Deliberately not version- or
 * variant-aware: the point is to keep a value Postgres would reject outright
 * from ever reaching a query, not to assert which UUID version produced it.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True when `value` is a canonical hyphenated UUID.
 *
 * Narrower than "everything Postgres accepts" on purpose — Postgres also takes
 * unhyphenated, braced (`{...}`), and URN (`urn:uuid:...`) forms, and this
 * rejects all three. Every id we generate or link to is canonical, so widening
 * the matcher would only let odder strings through to a query.
 *
 * Route params are the reason this exists. The app claims the `/member/*` deep
 * link prefix (see `app.json`), so any wafflecamp.com path under it — including
 * pages that only exist on the web portal — resolves to `member/[id]` with the
 * path segment as `id`. Passing that straight to a `uuid` column produces a
 * Postgres 400, not an empty result.
 */
export function isUuid(value: unknown): boolean {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
