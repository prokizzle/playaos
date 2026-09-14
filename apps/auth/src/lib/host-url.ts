/**
 * Builds cross-host URLs to other playaos.{app|local} subdomains, derived
 * from `NEXT_PUBLIC_BASE_DOMAIN`. Strips a trailing `:port` so a dev value
 * like `localhost:3200` cleanly produces `https://app.localhost` rather than
 * the malformed `https://app.localhost:3200`. Returns `null` when the env
 * var is unset or misconfigured (empty, whitespace, scheme-prefixed,
 * path-containing, etc.) — callers should surface this to the user rather
 * than silently misrouting to a default production host.
 */
function buildSubdomainUrl(prefix: string, path: string): string | null {
  // Defense-in-depth on the prefix: callers in this repo always pass a
  // validated slug or the literal "app", but the exported API surface accepts
  // an arbitrary string. Validating here closes the open-redirect / fragment-
  // injection vector (`prefix = "evil.com#"` → `https://evil.com#.playaos.app/`).
  if (!/^[a-z0-9-]+$/.test(prefix)) return null;
  const rawBaseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  if (!rawBaseDomain) return null;
  // Only strip a trailing numeric port (e.g., `localhost:3200` → `localhost`).
  // Scheme prefixes and other `:` content remain intact so the hostname-shape
  // check below rejects them rather than silently truncating to "https" etc.
  const baseDomainNoPort = rawBaseDomain.replace(/:\d+$/, "");
  // Bare-hostname pattern: alphanumerics, dots, hyphens. Rejects empty,
  // whitespace, slashes, @, etc. that could be exploited via env misconfig.
  if (!/^[a-z0-9.-]+$/i.test(baseDomainNoPort)) return null;
  return `https://${prefix}.${baseDomainNoPort}${path}`;
}

/** Absolute URL on a verified custom domain host (ADR-090). */
export function customDomainHostUrl(hostname: string, path = "/"): string | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
    return null;
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `https://${host}${normalizedPath}`;
}

/** Platform host URL (`app.{BASE_DOMAIN}{path}`). */
export function platformAppUrl(path = "/"): string | null {
  return buildSubdomainUrl("app", path);
}

/** Camp portal host URL (`{slug}.{BASE_DOMAIN}{path}`). */
export function campHostUrl(slug: string, path = "/"): string | null {
  return buildSubdomainUrl(slug, path);
}

/** Apex (marketing/dashboard) URL (`https://{BASE_DOMAIN}{path}`). */
export function marketingAppUrl(path = "/"): string | null {
  const rawBaseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  if (!rawBaseDomain) return null;
  // Validate the host without the port, but preserve the port when building the
  // URL so dev (`localhost:3200`) redirects to :3200, not :80.
  const portMatch = rawBaseDomain.match(/:(\d+)$/);
  const baseDomainNoPort = rawBaseDomain.replace(/:\d+$/, "");
  if (!/^[a-z0-9.-]+$/i.test(baseDomainNoPort)) return null;
  const proto = baseDomainNoPort.includes("localhost") ? "http" : "https";
  const port = portMatch ? `:${portMatch[1]}` : "";
  return `${proto}://${baseDomainNoPort}${port}${path}`;
}
