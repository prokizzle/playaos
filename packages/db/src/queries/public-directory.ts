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

/**
 * Public camp directory (PLA-853): camps that opted into a public profile
 * (`public_profile_enabled`), optionally filtered by community slug and a
 * fuzzy name query. Returns only public-safe fields. Anonymous, read-only.
 */
export async function listPublicCamps(opts: { communitySlug?: string; query?: string } = {}): Promise<PublicCamp[]> {
  const filters = [eq(organizations.publicProfileEnabled, true)];
  if (opts.query) {
    filters.push(ilike(organizations.name, `%${opts.query}%`));
  }
  if (opts.communitySlug) {
    filters.push(eq(communities.slug, opts.communitySlug));
  }

  const rows = await dbAdmin
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      tagline: organizations.tagline,
      description: organizations.description,
      logoUrl: organizations.logoUrl,
      heroUrl: organizations.heroUrl,
      communityName: communities.name,
      communitySlug: communities.slug,
    })
    .from(organizations)
    .leftJoin(communities, eq(organizations.communityId, communities.id))
    .where(and(...filters))
    .orderBy(asc(organizations.name));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    tagline: r.tagline,
    description: r.description,
    logoUrl: r.logoUrl,
    heroUrl: r.heroUrl,
    community: r.communitySlug ? { name: r.communityName ?? "", slug: r.communitySlug } : null,
  }));
}
