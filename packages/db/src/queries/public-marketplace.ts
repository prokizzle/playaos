import { and, desc, eq, sql } from "drizzle-orm";

import { db, dbRls } from "../client";
import { buildPublicRlsToken } from "../rls";
import { listingFlags, listings } from "../schema/schema";

const LISTING_CATEGORIES = [
  "for_sale",
  "free",
  "wanted",
  "services",
  "gigs",
  "housing",
  "lost_found",
  "rides",
  "community",
  "missed_connections",
] as const;
export type ListingCategory = (typeof LISTING_CATEGORIES)[number];
export const LISTING_FLAG_REASONS = ["spam", "prohibited", "other"] as const;
export type ListingFlagReason = (typeof LISTING_FLAG_REASONS)[number];

export interface CreateListingInput {
  category: ListingCategory;
  subcategory?: string | null;
  title: string;
  body: string;
  price?: number | null;
  location?: string | null;
  replyEmail: string;
}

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

/**
 * Create a listing as a signed-in public account (M4 write path). Runs through
 * dbRls so the `listings_insert_own` RLS policy enforces `user_id = the caller`
 * — the row's owner is bound to the JWT's `sub`, not trusted from input.
 */
export async function createListing(
  ctx: { supabaseUserId: string },
  input: CreateListingInput,
): Promise<{ id: string }> {
  const [row] = await dbRls.rls(buildPublicRlsToken(ctx), (tx) =>
    tx
      .insert(listings)
      .values({
        userId: ctx.supabaseUserId,
        category: input.category,
        subcategory: input.subcategory ?? null,
        title: input.title,
        body: input.body,
        price: input.price ?? null,
        location: input.location ?? null,
        replyEmail: input.replyEmail,
      })
      .returning({ id: listings.id }),
  );
  if (!row) throw new Error("createListing: insert returned no row");
  return row;
}

/**
 * Flag a listing for moderation as a signed-in public account. One flag per
 * (listing, user) — a repeat flag is a no-op (the unique constraint). RLS
 * (`listing_flags_insert_own`) binds the flagger to the JWT's `sub`.
 */
export async function flagListing(
  ctx: { supabaseUserId: string },
  listingId: string,
  reason: ListingFlagReason,
): Promise<void> {
  await dbRls.rls(buildPublicRlsToken(ctx), (tx) =>
    tx
      .insert(listingFlags)
      .values({ listingId, userId: ctx.supabaseUserId, reason })
      .onConflictDoNothing({ target: [listingFlags.listingId, listingFlags.userId] }),
  );
}
