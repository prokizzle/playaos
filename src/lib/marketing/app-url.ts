import { getAppUrl } from "@/lib/app-url";

function getBaseDomain(): string {
  return (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

function getDefaultAppUrl(): string {
  return `https://app.${getBaseDomain()}`;
}

/**
 * Marketing-site origin (playaos.app) for SEO metadata, sitemaps, and JSON-LD.
 * Normalized: no trailing slash, so `${getMarketingSiteUrl()}/path` is safe.
 */
export function getMarketingSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://playaos.app").replace(/\/+$/, "");
}

/** App origin for marketing CTAs and block URL resolution. */
export function getMarketingAppUrl(): string {
  const fromEnv = getAppUrl();
  if (fromEnv) {
    return fromEnv.replace(/\/+$/, "");
  }
  return getDefaultAppUrl();
}

/**
 * Canonical login URL on the auth app (`auth.{BASE_DOMAIN}/login`). Marketing
 * CTAs must NOT use `${getMarketingAppUrl()}/login` — that resolves to the
 * marketing origin (window.location.origin) when NEXT_PUBLIC_APP_URL is unset,
 * producing a `playaos.app/login` 404. Login lives only on the auth app.
 */
export function getMarketingLoginUrl(): string {
  const baseDomain = getBaseDomain();
  const proto = baseDomain.includes("localhost") ? "http" : "https";
  return `${proto}://auth.${baseDomain}/login`;
}

/**
 * A camp portal's URL (`{slug}.{BASE_DOMAIN}`) — for the dashboard's camps list.
 * Returns `null` for a slug that fails the open-redirect / fragment-injection
 * guard (e.g. `evil.com#` → `https://evil.com#.playaos.app/`); the caller skips
 * it. Returning null (not throwing) avoids crashing the dashboard render.
 */
export function getCampPortalUrl(slug: string): string | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const baseDomain = getBaseDomain();
  const proto = baseDomain.includes("localhost") ? "http" : "https";
  return `${proto}://${slug}.${baseDomain}`;
}
