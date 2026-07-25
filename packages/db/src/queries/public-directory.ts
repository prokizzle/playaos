import { and, asc, eq, ilike } from "drizzle-orm";

import { dbAdmin } from "../client";
import { communities, organizations } from "../schema/schema";

export interface PublicCamp {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  logoUrl: string | null;
  heroUrl: string | null;
  community: { name: string; slug: string } | null;
}

const PUBLIC_CAMP_COLUMNS = {
  id: organizations.id,
  name: organizations.name,
  slug: organizations.slug,
  tagline: organizations.tagline,
  description: organizations.description,
  logoUrl: organizations.logoUrl,
  heroUrl: organizations.heroUrl,
  communityName: communities.name,
  communitySlug: communities.slug,
} as const;

interface PublicCampRow {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  logoUrl: string | null;
  heroUrl: string | null;
  communityName: string | null;
  communitySlug: string | null;
}

function mapPublicCamp(r: PublicCampRow): PublicCamp {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    tagline: r.tagline,
    description: r.description,
    logoUrl: r.logoUrl,
    heroUrl: r.heroUrl,
    community: r.communitySlug ? { name: r.communityName ?? "", slug: r.communitySlug } : null,
  };
}

/**
 * Public camp directory (PLA-853): camps that opted into a public profile
 * (`public_profile_enabled`), optionally filtered by community slug and a
 * fuzzy name query, and optionally capped with `limit`. Returns only
 * public-safe fields. Anonymous, read-only.
 */
export async function listPublicCamps(
  opts: { communitySlug?: string; query?: string; limit?: number } = {},
): Promise<PublicCamp[]> {
  const filters = [eq(organizations.publicProfileEnabled, true)];
  if (opts.query) {
    filters.push(ilike(organizations.name, `%${opts.query}%`));
  }
  if (opts.communitySlug) {
    filters.push(eq(communities.slug, opts.communitySlug));
  }

  const base = dbAdmin
    .select(PUBLIC_CAMP_COLUMNS)
    .from(organizations)
    .leftJoin(communities, eq(organizations.communityId, communities.id))
    .where(and(...filters))
    .orderBy(asc(organizations.name));

  const rows = await (opts.limit != null ? base.limit(opts.limit) : base);

  return rows.map(mapPublicCamp);
}

/**
 * Fetch a single public camp by slug — a targeted lookup for the MCP `fetch`
 * tool (PLA-962), avoiding a full-directory scan + client-side find. Enforces
 * `public_profile_enabled` so only opted-in camps resolve. Returns null when no
 * matching public camp exists. Anonymous, read-only.
 */
export async function getPublicCampBySlug(slug: string): Promise<PublicCamp | null> {
  const [row] = await dbAdmin
    .select(PUBLIC_CAMP_COLUMNS)
    .from(organizations)
    .leftJoin(communities, eq(organizations.communityId, communities.id))
    .where(and(eq(organizations.publicProfileEnabled, true), eq(organizations.slug, slug)))
    .limit(1);
  return row ? mapPublicCamp(row) : null;
}
