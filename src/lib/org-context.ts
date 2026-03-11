import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

const RESERVED_SUBDOMAINS = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

/**
 * Extract subdomain from host, or null if it's the base domain, www, or a reserved subdomain.
 */
export function extractSubdomain(host: string): string | null {
  // Strip port
  const hostname = host.split(":")[0];

  // Check if this is a subdomain of the base domain
  if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
    const subdomain = hostname.slice(0, -`.${BASE_DOMAIN}`.length);
    if (!subdomain || RESERVED_SUBDOMAINS.has(subdomain)) return null;
    return subdomain;
  }

  // Not a subdomain of our base domain (might be a custom domain)
  return null;
}

export type ResolvedOrg = {
  id: string;
  slug: string;
  name: string;
  customDomain: string | null;
  features: Record<string, unknown>;
  preset: string | null;
  plan: string;
  logoUrl: string | null;
  heroUrl: string | null;
  tagline: string | null;
  description: string | null;
};

/**
 * Resolve an org from a host header.
 * Checks subdomain first, then custom_domain match.
 * Returns null for reserved subdomains, www, and base domain.
 */
export async function resolveOrgFromHost(host: string): Promise<ResolvedOrg | null> {
  const hostname = host.split(":")[0];

  // Reserved or base domain — not an org portal
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}` || hostname === `app.${BASE_DOMAIN}`) {
    return null;
  }

  const subdomain = extractSubdomain(hostname);

  // Custom domain (doesn't match our subdomain pattern)
  if (!subdomain) {
    const row = await db.query.organizations.findFirst({
      where: eq(organizations.customDomain, hostname),
      columns: {
        id: true,
        slug: true,
        name: true,
        customDomain: true,
        features: true,
        preset: true,
        plan: true,
        logoUrl: true,
        heroUrl: true,
        tagline: true,
        description: true,
      },
    });
    if (!row) return null;
    return { ...row, features: (row.features ?? {}) as Record<string, unknown>, plan: row.plan ?? "free" };
  }

  // Subdomain match
  const row = await db.query.organizations.findFirst({
    where: eq(organizations.slug, subdomain),
    columns: {
      id: true,
      slug: true,
      name: true,
      customDomain: true,
      features: true,
      preset: true,
      plan: true,
      logoUrl: true,
      heroUrl: true,
      tagline: true,
      description: true,
    },
  });
  if (!row) return null;
  return { ...row, features: (row.features ?? {}) as Record<string, unknown>, plan: row.plan ?? "free" };
}
