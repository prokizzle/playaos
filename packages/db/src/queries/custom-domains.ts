import { and, eq, isNotNull, or } from "drizzle-orm";

import { dbAdmin } from "../client";
import { organizations } from "../schema/organizations";

/**
 * Origins (`https://host`) for orgs whose custom / auth custom domain is DNS-verified.
 * Auth redirect allowlisting must use only these (plus env overlay) — ADR-090.
 */
export async function listVerifiedCustomDomainOrigins(): Promise<string[]> {
  const rows = await dbAdmin
    .select({
      customDomain: organizations.customDomain,
      authCustomDomain: organizations.authCustomDomain,
      customDomainVerifiedAt: organizations.customDomainVerifiedAt,
      authCustomDomainVerifiedAt: organizations.authCustomDomainVerifiedAt,
    })
    .from(organizations)
    .where(
      or(
        and(isNotNull(organizations.customDomain), isNotNull(organizations.customDomainVerifiedAt)),
        and(isNotNull(organizations.authCustomDomain), isNotNull(organizations.authCustomDomainVerifiedAt)),
      ),
    );

  const origins = new Set<string>();
  for (const row of rows) {
    if (row.customDomain && row.customDomainVerifiedAt) {
      origins.add(`https://${row.customDomain}`);
    }
    if (row.authCustomDomain && row.authCustomDomainVerifiedAt) {
      origins.add(`https://${row.authCustomDomain}`);
    }
  }
  return [...origins];
}

/**
 * Verified custom domain for a camp slug, if any.
 * For allowlisting / hosting — not for cookie session bounce (cookies stay on BASE_DOMAIN).
 */
export async function getVerifiedCustomDomainForSlug(slug: string): Promise<string | null> {
  const row = await dbAdmin.query.organizations.findFirst({
    where: and(eq(organizations.slug, slug), isNotNull(organizations.customDomainVerifiedAt)),
    columns: { customDomain: true, customDomainVerifiedAt: true },
  });
  // Re-check the verification gate in JS as well — mirrors listVerifiedCustomDomainOrigins above,
  // so the ADR-090 rule (an unverified domain is never allowlisted) holds even if the where
  // clause drops the isNotNull predicate, and the unit tests can pin it at the mock seam.
  return row?.customDomainVerifiedAt ? (row.customDomain ?? null) : null;
}
