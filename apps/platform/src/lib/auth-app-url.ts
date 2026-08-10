/**
 * Base URL for the auth app (auth.{BASE_DOMAIN}) that the platform host's
 * /login and /login/sso-callback routes redirect to. Mirrors the env-var
 * derivation used by src/lib/auth/flags.ts so both apps build the same URL:
 * strip any :port suffix so a local dev value like `localhost:3200` doesn't
 * produce `https://auth.localhost:3200`. Defaults to https://auth.playaos.app.
 */
const baseDomainNoPort = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app").split(":")[0];
/** Override for local/CI multi-app (e.g. `http://auth.playaos.local:3002`). */
export const AUTH_APP_URL = (process.env.AUTH_APP_URL ?? `https://auth.${baseDomainNoPort}`).replace(/\/+$/, "");
