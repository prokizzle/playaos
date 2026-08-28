import { unstable_cache } from "next/cache";

import { dbAdmin, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

export interface BrandingProps {
  orgId: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  legalCopy: string | null;
  showPoweredBy: boolean;
}

// 1-minute TTL. Branding (logo/name/color/legal copy) changes rarely and is
// edited from the platform admin; a 60s window matches the existing
// shift_roles / task_categories caching. This is the PLA-1158 mitigation: the
// login layout and page each call this lookup (2x per page load), and every
// hit is a checkout on the shared Supavisor transaction pooler
// (aws-1-us-east-1.pooler.supabase.com:6543). Caching here reduces pooler
// pressure on the highest-traffic unauthenticated path while the infra-side
// pool sizing is sorted out.
const CACHE_TTL = 60;

async function fetchBrandingForSlugUncached(slug: string): Promise<BrandingProps | null> {
  // Pre-auth (we don't know the user yet), so read via dbAdmin rather than
  // dbRls. Returns null on unknown slug; the camp layout converts that to a 404.
  const row = await dbAdmin.query.organizations.findFirst({
    columns: {
      id: true,
      name: true,
      authLogoUrl: true,
      authPrimaryColor: true,
      authLegalCopy: true,
      authShowPoweredBy: true,
    },
    where: eq(organizations.slug, slug),
  });
  if (!row) return null;
  return {
    orgId: row.id,
    name: row.name,
    logoUrl: row.authLogoUrl,
    primaryColor: row.authPrimaryColor,
    legalCopy: row.authLegalCopy,
    showPoweredBy: row.authShowPoweredBy ?? true,
  };
}

// The cached function is defined once at module level. Calling
// `unstable_cache` inside the function body would create a new cache instance
// per request, defeating cross-request caching entirely (the PLA-1158
// mitigation). This mirrors the `getOrgContent` pattern in
// apps/portal/src/lib/content/get-org-content.ts.
const getBrandingForSlugCached = unstable_cache(fetchBrandingForSlugUncached, ["org_branding"], {
  revalidate: CACHE_TTL,
});

/**
 * Slug → branding lookup, cached cross-request for 60s via `unstable_cache`.
 */
export async function getBrandingForSlug(slug: string): Promise<BrandingProps | null> {
  return getBrandingForSlugCached(slug);
}
