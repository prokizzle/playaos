/**
 * Canonical app-host constants. Use these instead of redeclaring inline
 * `process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app"` (PLA-595) — drift
 * between callsites was caught when one place fixed the fallback and others
 * didn't.
 *
 * The Next.js build inlines `NEXT_PUBLIC_*` at compile time for consumers
 * that go through Next's bundler. Non-Next consumers (Node runtime) read at
 * runtime, which is fine because the value is configured via the deploy env.
 *
 * For non-prod environments that need a different fallback (e.g. the e2e
 * suite uses `playaos.local`), keep that override at the consumer — this
 * module intentionally only encodes the production default.
 */
export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

/**
 * Canonical public origin for a camp org — `https://{slug}.{BASE_DOMAIN}`.
 *
 * Use this for anything embedded in an outbound artifact (email links, webhook
 * payloads) so it resolves to the right camp. Do NOT use `getAppUrl()` there: it
 * is build-time/env based and falls back to the internal `VERCEL_URL` (PLA-825).
 *
 * The slug is validated against the same `[a-z0-9-]` shape orgs are constrained to
 * at creation — a malformed slug would otherwise inject an arbitrary host into the
 * URL (e.g. `evil.com/x` → `https://evil.com/x.playaos.app`), so fail fast instead.
 */
export function orgOrigin(slug: string): string {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`orgOrigin: invalid org slug "${slug}"`);
  return `https://${slug}.${BASE_DOMAIN}`;
}
