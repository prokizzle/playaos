import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema/organizations";
import { eq, type SQL } from "drizzle-orm";

import { withTransientDbRetry } from "./transient-db-retry";

const RESERVED_SUBDOMAINS = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

/**
 * Extract subdomain from host, or null if it's the base domain, www, or a reserved subdomain.
 */
export function extractSubdomain(host: string): string | null {
  const hostname = host.split(":")[0];

  if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
    const subdomain = hostname.slice(0, -`.${BASE_DOMAIN}`.length);
    if (!subdomain || RESERVED_SUBDOMAINS.has(subdomain)) return null;
    return subdomain;
  }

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

/** Column projection shared between the slug + customDomain lookups. */
const ORG_COLUMNS = {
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
} as const;

/**
 * Load a single org row using the shared projection and normalize the nullable
 * jsonb `features` + nullable `plan` fields so callers can rely on a stable shape.
 */
async function loadOrg(where: SQL): Promise<ResolvedOrg | null> {
  const row = await withTransientDbRetry(() => dbAdmin.query.organizations.findFirst({ where, columns: ORG_COLUMNS }));
  if (!row) return null;
  return {
    ...row,
    features: (row.features as Record<string, unknown> | null) ?? {},
    plan: row.plan ?? "free",
  };
}

/**
 * Resolve an org from a host header. Checks subdomain first, then custom_domain match.
 * Returns null for reserved subdomains, www, and base domain.
 */
export async function resolveOrgFromHost(host: string): Promise<ResolvedOrg | null> {
  const hostname = host.split(":")[0];

  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}` || hostname === `app.${BASE_DOMAIN}`) {
    return null;
  }

  const subdomain = extractSubdomain(hostname);
  if (!subdomain) {
    return loadOrg(eq(organizations.customDomain, hostname));
  }
  return loadOrg(eq(organizations.slug, subdomain));
}
