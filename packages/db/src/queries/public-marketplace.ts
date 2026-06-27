import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "../client";
import { listings } from "../schema/schema";

export interface PublicListing {
  id: string;
  category: string;
  subcategory: string | null;
  title: string;
  body: string;
  price: number | null;
  location: string | null;
  createdAt: string | null;
}

const PUBLIC_COLUMNS = {
  id: listings.id,
  category: listings.category,
  subcategory: listings.subcategory,
  title: listings.title,
  body: listings.body,
  price: listings.price,
  location: listings.location,
  createdAt: listings.createdAt,
} as const;

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;

/**
 * Public marketplace browse + search (M4). Returns only ACTIVE listings and
 * only public-safe columns — never `user_id` or `reply_email` (contact happens
 * via the reply flow, which never exposes the address). Optional category
 * filter; optional `query` runs Postgres FTS (`websearch_to_tsquery`) ordered by
 * `ts_rank`, else newest-first. Anonymous, read-only.
 */
export async function listPublicListings(
  opts: { category?: string; query?: string; limit?: number; offset?: number } = {},
): Promise<PublicListing[]> {
  const limit = Math.min(Math.max(1, opts.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
  const offset = Math.max(0, opts.offset ?? 0);

  const filters = [eq(listings.status, "active")];
  if (opts.category) {
    filters.push(eq(listings.category, opts.category));
  }

  const query = opts.query?.trim();
  if (query) {
    const tsquery = sql`websearch_to_tsquery('english', ${query})`;
    return db
      .select(PUBLIC_COLUMNS)
      .from(listings)
      .where(and(...filters, sql`${listings.searchVector} @@ ${tsquery}`))
      .orderBy(desc(sql`ts_rank(${listings.searchVector}, ${tsquery})`), desc(listings.createdAt))
      .limit(limit)
      .offset(offset);
  }

  return db
    .select(PUBLIC_COLUMNS)
    .from(listings)
    .where(and(...filters))
    .orderBy(desc(listings.createdAt))
    .limit(limit)
    .offset(offset);
}
