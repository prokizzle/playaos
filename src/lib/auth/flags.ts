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
