import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { dbAdmin, dbRls } from "../client";
import { withPoolRetry } from "../pool-retry";
import { buildPublicRlsToken } from "../rls";
import { listingFlags, listingImages, listingReplies, listings } from "../schema/schema";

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

  // scope='public' is REQUIRED here, not just RLS: these run on `db` (dbAdmin,
  // bypasses RLS), so camp-scoped listings would otherwise leak into the
  // anonymous public browse.
  const filters = [eq(listings.status, "active"), eq(listings.scope, "public")];
  if (opts.category) {
    filters.push(eq(listings.category, opts.category));
  }

  const query = opts.query?.trim();
  // Built inside the thunk so a retry issues a fresh query rather than
  // re-awaiting one builder (Sentry PLAYA-OS-15: a Supavisor checkout timeout
  // on the anonymous /marketplace read 500s the page instead of being waited
  // out — it clears in milliseconds).
  const run = () => {
    if (query) {
      const tsquery = sql`websearch_to_tsquery('english', ${query})`;
      return dbAdmin
        .select(PUBLIC_COLUMNS)
        .from(listings)
        .where(and(...filters, sql`${listings.searchVector} @@ ${tsquery}`))
        .orderBy(desc(sql`ts_rank(${listings.searchVector}, ${tsquery})`), desc(listings.createdAt))
        .limit(limit)
        .offset(offset);
    }

    return dbAdmin
      .select(PUBLIC_COLUMNS)
      .from(listings)
      .where(and(...filters))
      .orderBy(desc(listings.createdAt))
      .limit(limit)
      .offset(offset);
  };

  return withPoolRetry(run);
}

/**
 * Fetch a single ACTIVE listing by id with public-safe columns only (no
 * `user_id` / `reply_email`). Returns null for a missing or non-active listing
 * (the public detail page renders a 404 in that case). Anonymous, read-only.
 */
export async function getPublicListingById(id: string): Promise<PublicListing | null> {
  const [row] = await dbAdmin
    .select(PUBLIC_COLUMNS)
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.status, "active"), eq(listings.scope, "public")))
    .limit(1);
  return row ?? null;
}

/**
 * List an ACTIVE listing's image storage paths, ordered by position. Privileged
 * read (dbAdmin bypasses RLS), so the active check is enforced in the query via
 * an inner join on `listings.status` — a listing that flips to non-active (e.g.
 * a moderation removal) never leaks its images, even if it passed an earlier
 * check. The caller resolves each path to a short-lived signed URL.
 */
export async function getListingImages(listingId: string): Promise<{ storagePath: string; position: number }[]> {
  return dbAdmin
    .select({ storagePath: listingImages.storagePath, position: listingImages.position })
    .from(listingImages)
    .innerJoin(listings, eq(listingImages.listingId, listings.id))
    .where(and(eq(listingImages.listingId, listingId), eq(listings.status, "active"), eq(listings.scope, "public")))
    .orderBy(listingImages.position);
}

/**
 * First image (lowest position) per ACTIVE listing for a set of ids — for browse
 * thumbnails. One query (inArray + active join); the caller batch-signs the
 * paths. Returns a `listingId -> storagePath` map (listings without an image are
 * absent).
 */
export async function getFirstImagesForListings(listingIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (listingIds.length === 0) return out;

  const rows = await dbAdmin
    .select({ listingId: listingImages.listingId, storagePath: listingImages.storagePath })
    .from(listingImages)
    .innerJoin(listings, eq(listingImages.listingId, listings.id))
    .where(
      and(inArray(listingImages.listingId, listingIds), eq(listings.status, "active"), eq(listings.scope, "public")),
    )
    .orderBy(listingImages.listingId, listingImages.position);

  // rows are ordered by (listingId, position) — keep the first (lowest position) per listing.
  for (const r of rows) {
    if (!out.has(r.listingId)) out.set(r.listingId, r.storagePath);
  }
  return out;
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

/** A public listing auto-hides for admin review once it reaches this many distinct flags (PLA-869). */
export const AUTO_HIDE_FLAG_THRESHOLD = 3;

/**
 * Auto-hide a listing once it reaches {@link AUTO_HIDE_FLAG_THRESHOLD} distinct flags (PLA-869). Runs
 * on the privileged client — the flagger is not the owner, so this bypasses the owner-only update RLS.
 * Only transitions an `active` listing to `hidden` (never touches a `removed`/already-`hidden` one).
 * Best-effort: a race between two concurrent flags at the boundary self-heals on the next flag.
 */
async function maybeAutoHideListing(listingId: string): Promise<void> {
  const [row] = await dbAdmin
    .select({ count: sql<number>`count(*)::int` })
    .from(listingFlags)
    .where(eq(listingFlags.listingId, listingId));
  if ((row?.count ?? 0) >= AUTO_HIDE_FLAG_THRESHOLD) {
    // Only auto-hide a PUBLIC, currently-active listing — camp-scoped listings aren't part of the
    // public moderation surface (a stray flag on a camp listing UUID must not hide it cross-tenant).
    await dbAdmin
      .update(listings)
      .set({ status: "hidden" })
      .where(and(eq(listings.id, listingId), eq(listings.status, "active"), eq(listings.scope, "public")));
  }
}

/**
 * Flag a listing for moderation as a signed-in public account. One flag per
 * (listing, user) — a repeat flag is a no-op (the unique constraint). RLS
 * (`listing_flags_insert_own`) binds the flagger to the JWT's `sub`. Once a
 * listing crosses the flag threshold it auto-hides pending admin review (PLA-869).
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
  await maybeAutoHideListing(listingId);
}

/**
 * Resolve a listing's owner id (the `global_accounts` / Supabase user id), or
 * null if the listing doesn't exist. Privileged read (dbAdmin) used to gate
 * image-upload-URL issuance to the listing's owner before the RLS-enforced
 * attach step.
 */
export async function getListingOwnerId(listingId: string): Promise<string | null> {
  const [row] = await dbAdmin
    .select({ userId: listings.userId })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);
  return row?.userId ?? null;
}

/**
 * Attach an uploaded image to a listing as its owner. Runs through dbRls so the
 * `listing_images_write_own` RLS policy enforces that the listing belongs to the
 * caller; the unique `(listing_id, position)` constraint prevents duplicate slots.
 */
export async function addListingImage(
  ctx: { supabaseUserId: string },
  input: { listingId: string; storagePath: string; position: number },
): Promise<{ id: string }> {
  const [row] = await dbRls.rls(buildPublicRlsToken(ctx), (tx) =>
    tx
      .insert(listingImages)
      .values({ listingId: input.listingId, storagePath: input.storagePath, position: input.position })
      .returning({ id: listingImages.id }),
  );
  if (!row) throw new Error("addListingImage: insert returned no row");
  return row;
}

export interface ListingReplyTarget {
  replyEmail: string;
  title: string;
  status: string;
}

/**
 * Read a listing's reply target — the (column-revoked) `reply_email` plus title
 * and status. Privileged read (dbAdmin) because anon/authenticated roles can't
 * SELECT `reply_email`; used by the reply flow to notify the owner. Null if the
 * listing doesn't exist.
 */
export async function getListingReplyTarget(listingId: string): Promise<ListingReplyTarget | null> {
  const [row] = await dbAdmin
    .select({ replyEmail: listings.replyEmail, title: listings.title, status: listings.status })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);
  return row ?? null;
}

/**
 * Record a reply (a contact event) to a listing from a signed-in public account.
 * dbRls binds `from_user_id` to the JWT's `sub` (`listing_replies_insert_own`).
 * The reply message itself is not stored — it rides the notification email.
 */
export async function createListingReply(ctx: { supabaseUserId: string }, listingId: string): Promise<{ id: string }> {
  const [row] = await dbRls.rls(buildPublicRlsToken(ctx), (tx) =>
    tx
      .insert(listingReplies)
      .values({ listingId, fromUserId: ctx.supabaseUserId })
      .returning({ id: listingReplies.id }),
  );
  if (!row) throw new Error("createListingReply: insert returned no row");
  return row;
}

// ─── Dashboard owner views ───────────────────────────────────────────────

export interface OwnerListing {
  id: string;
  category: string;
  subcategory: string | null;
  title: string;
  body: string;
  price: number | null;
  location: string | null;
  status: string;
  createdAt: string | null;
}

/** List all listings owned by a public account (any status). Privileged read. */
export async function listListingsByOwner(supabaseUserId: string): Promise<OwnerListing[]> {
  return dbAdmin
    .select({
      id: listings.id,
      category: listings.category,
      subcategory: listings.subcategory,
      title: listings.title,
      body: listings.body,
      price: listings.price,
      location: listings.location,
      status: listings.status,
      createdAt: listings.createdAt,
    })
    .from(listings)
    .where(eq(listings.userId, supabaseUserId))
    .orderBy(desc(listings.createdAt));
}

export interface OwnerReply {
  id: string;
  listingId: string;
  listingTitle: string;
  sentAt: string | null;
}

/** List replies received on listings owned by a public account. Privileged read. */
export async function listRepliesForOwner(supabaseUserId: string): Promise<OwnerReply[]> {
  return dbAdmin
    .select({
      id: listingReplies.id,
      listingId: listingReplies.listingId,
      listingTitle: listings.title,
      sentAt: listingReplies.sentAt,
    })
    .from(listingReplies)
    .innerJoin(listings, eq(listingReplies.listingId, listings.id))
    .where(eq(listings.userId, supabaseUserId))
    .orderBy(desc(listingReplies.sentAt));
}

/** Update editable fields of your own listing. Privileged write — scoped to owner. */
export async function updateListing(
  supabaseUserId: string,
  id: string,
  patch: { title?: string; body?: string; price?: number | null; category?: string; subcategory?: string | null },
): Promise<{ updated: boolean }> {
  const [result] = await dbAdmin
    .update(listings)
    .set(patch)
    .where(and(eq(listings.id, id), eq(listings.userId, supabaseUserId)))
    .returning({ id: listings.id });
  return { updated: !!result };
}

/** Soft-delete your own listing (set status to removed). Privileged write — scoped to owner. */
export async function deactivateListing(supabaseUserId: string, id: string): Promise<{ removed: boolean }> {
  const [result] = await dbAdmin
    .update(listings)
    .set({ status: "removed" })
    .where(and(eq(listings.id, id), eq(listings.userId, supabaseUserId)))
    .returning({ id: listings.id });
  return { removed: !!result };
}
