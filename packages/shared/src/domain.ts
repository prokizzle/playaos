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
