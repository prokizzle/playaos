/**
 * `PLAYAOS_BACKEND` global flag (PLA-1188 / ADR-086).
 *
 * One switch decides whether a domain reaches PlayaOS over REST or falls back
 * to the legacy Supabase implementation. It is read once when this module is
 * first evaluated, defaulting to `legacy`, and flipped in production once at
 * Phase 5 (PLA-1172).
 *
 * Per-domain overrides exist only for local development and rehearsal — the
 * two databases hold different ids until the Phase 3 migration — and are
 * refused in production.
 */

export type PlayaosBackend = "legacy" | "playaos";

function parse(value: string | undefined, fallback: PlayaosBackend): PlayaosBackend {
  return value === "playaos" ? "playaos" : value === "legacy" ? "legacy" : fallback;
}

/** Resolved once at module load. */
const GLOBAL_BACKEND: PlayaosBackend = parse(process.env.PLAYAOS_BACKEND, "legacy");

export function globalBackend(): PlayaosBackend {
  return GLOBAL_BACKEND;
}

function overrideVar(domain: string): string {
  return `PLAYAOS_BACKEND__${domain.toUpperCase()}`;
}

/**
 * Resolve the backend for a domain. A `PLAYAOS_BACKEND__<DOMAIN>` override wins
 * locally, but throws in production so a per-domain split can never ship.
 */
export function resolveBackend(domain: string): PlayaosBackend {
  const override = process.env[overrideVar(domain)];
  if (!override) {
    return GLOBAL_BACKEND;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(`Per-domain ${overrideVar(domain)} override is not allowed in production`);
  }
  return parse(override, GLOBAL_BACKEND);
}
