/**
 * Shared host → auth.playaos.app redirect logic for the portal's /login and
 * /login/sso-callback routes. Both pages bounce to the canonical auth surface;
 * the only thing that varies is the path suffix and query string.
 *
 * Reserved-subdomain list mirrors src/lib/org-context.ts so hosts like
 * help.playaos.app and admin.playaos.app don't get treated as camp slugs.
 * `auth` is also reserved here defensively — Vercel routes auth.playaos.app
 * to apps/auth, not apps/portal, so this code path shouldn't execute on that
 * host, but excluding it keeps the helper safe against routing misconfig.
 */

const RESERVED_SUBDOMAINS = new Set(["auth", "app", "www", "api", "studio", "status", "docs", "help", "admin"]);

/**
 * Extract the camp slug from a Host header. Returns `null` if the host is the
 * apex domain, a reserved subdomain, or doesn't match the expected
 * `<slug>.<baseDomain>` shape.
 *
 * Matching is case-insensitive — without normalization the RESERVED set
 * would miss mixed-case reserved hosts like HELP.playaos.app.
 */
export function extractCampSlug(host: string, baseDomain: string): string | null {
  const hostNoPort = host.split(":")[0].toLowerCase();
  const baseDomainNoPort = baseDomain.split(":")[0].toLowerCase();
  if (!hostNoPort.endsWith(`.${baseDomainNoPort}`)) return null;

  const candidate = hostNoPort.slice(0, -(baseDomainNoPort.length + 1));
  if (!candidate || RESERVED_SUBDOMAINS.has(candidate)) return null;
  return candidate;
}

/**
 * Build the absolute redirect URL to the auth app for a given portal path.
 * `pathSuffix` is the segment after `/c/{slug}` (e.g. `/login`,
 * `/login/sso-callback`). If no slug can be extracted, falls back to the
 * neutral auth surface (`auth.playaos.app${pathSuffix}`).
 *
 * `search` is appended as a query string. Pass URLSearchParams or a pre-built
 * query string so callers can forward arbitrary params — e.g. `return_to` for
 * the login path, or OAuth/provider callback params for the sso-callback path.
 */
export function buildAuthRedirectUrl(
  host: string,
  baseDomain: string,
  pathSuffix: string,
  search?: URLSearchParams | string,
): string {
  const baseDomainNoPort = baseDomain.split(":")[0].toLowerCase();
  const slug = extractCampSlug(host, baseDomain);
  // AUTH_APP_URL lets local/CI point at auth on a non-443 port without Caddy.
  const authBase = (process.env.AUTH_APP_URL ?? `https://auth.${baseDomainNoPort}`).replace(/\/+$/, "");
  const target = slug ? `${authBase}/c/${slug}${pathSuffix}` : `${authBase}${pathSuffix}`;
  const qs = search instanceof URLSearchParams ? search.toString() : (search ?? "").replace(/^\?/, "");
  return qs ? `${target}?${qs}` : target;
}
