/**
 * PLA-490 Phase 2 rollout flag. When `true`, the three internal auth routes
 * redirect to the camp-scoped `auth.playaos.app` routes for PORTAL hosts:
 *   - `/login` → `auth.playaos.app/c/{slug}/login`
 *   - `/sign-up` → `auth.playaos.app/c/{slug}/sign-up`
 *   - `/login/sso-callback` → `auth.playaos.app/c/{slug}/login/sso-callback`
 *     (preserves the incoming query string for Clerk's OAuth callback handler).
 *
 * The PLATFORM host (`app.playaos.app`) stays on the legacy inline form
 * regardless of this flag, because `apps/auth` has no neutral `/login`,
 * `/sign-up`, or `/login/sso-callback` surfaces yet. A future Phase will
 * add those and unlock platform redirect too.
 *
 * When `false` (or unset), the legacy inline forms render unchanged.
 * Rollback is a single env change.
 *
 * Server- and client-readable (NEXT_PUBLIC_*). String comparison rather than
 * `Boolean(...)` so an unset / mis-cased value defaults safely to legacy.
 */
export const isAuthAppEnabled = process.env.NEXT_PUBLIC_AUTH_APP_ENABLED === "true";

/**
 * Auth app base URL, derived from `NEXT_PUBLIC_BASE_DOMAIN` the same way
 * `src/proxy.ts` derives `app.${BASE_DOMAIN}`. Strips any `:port` suffix so
 * a local dev value like `localhost:3200` doesn't produce
 * `https://auth.localhost:3200`. Defaults to `https://auth.playaos.app` when
 * the env is unset (production fallback). Local SSL dev (`*.playaos.local`)
 * needs to set `NEXT_PUBLIC_BASE_DOMAIN=playaos.local`.
 */
const baseDomainNoPort = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app").split(":")[0];
export const authAppUrl = `https://auth.${baseDomainNoPort}`;
