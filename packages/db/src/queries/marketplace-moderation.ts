import { and, desc, eq, ne, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { listingFlags, listings, platformStaff } from "../schema/schema";

/** Whether a Supabase auth user is PlayaOS platform staff — the marketplace-moderation gate (PLA-869). */
export async function isPlatformStaff(supabaseUserId: string): Promise<boolean> {
  const [row] = await dbAdmin
    .select({ id: platformStaff.supabaseUserId })
    .from(platformStaff)
    .where(eq(platformStaff.supabaseUserId, supabaseUserId))
    .limit(1);
  return row !== undefined;
}

/**
 * Admin moderation of the public marketplace (PLA-869). Cross-camp, platform-staff surface — all reads
 * and writes run on the privileged client (RLS-bypassing); callers must gate access to platform admins.
 */

/** Default cap on the moderation queue; `truncated` flags when it's hit so nothing drops silently. */
export const MODERATION_QUEUE_LIMIT = 200;

export interface FlaggedListing {
  id: string;
  title: string;
  status: string;
  scope: string;
  userId: string;
  createdAt: string;
  flagCount: number;
  reasons: string[];
}

/**
 * The moderation queue: every listing with at least one flag, auto-hidden ones first, then most-flagged.
 * Returns `truncated: true` when the result hit `limit` so the caller can surface it rather than
 * silently dropping rows (PLA-869 "log silent truncation").
 */
export async function getFlaggedListings(
  limit = MODERATION_QUEUE_LIMIT,
): Promise<{ items: FlaggedListing[]; truncated: boolean }> {
  const rows = await dbAdmin
    .select({
      id: listings.id,
      title: listings.title,
      status: listings.status,
      scope: listings.scope,
      userId: listings.userId,
      createdAt: listings.createdAt,
      flagCount: sql<number>`count(${listingFlags.id})::int`,
      reasons: sql<string[]>`array_agg(distinct ${listingFlags.reason})`,
    })
    .from(listings)
    .innerJoin(listingFlags, eq(listingFlags.listingId, listings.id))
    // Public marketplace only, and drop already-resolved (removed) listings so the queue doesn't fill
    // with settled items and truncate away newer flags.
    .where(and(eq(listings.scope, "public"), ne(listings.status, "removed")))
    .groupBy(listings.id)
    // Hidden (already auto-removed from browse) first, then by flag count.
    .orderBy(desc(sql`(${listings.status} = 'hidden')`), desc(sql`count(${listingFlags.id})`))
    .limit(limit + 1);

  const truncated = rows.length > limit;
  return { items: rows.slice(0, limit), truncated };
}

/**
 * Resolve a flagged **public** listing (PLA-869): `restore` returns a `hidden` listing to `active` and
 * clears its flags (so a stale count doesn't instantly re-hide it); `remove` marks it `removed`
 * (terminal). Scoped to `scope = 'public'` so this privileged path can't mutate a camp listing even if
 * mis-called; `restore` only affects a `hidden` listing, so an admin-`removed` one can't be un-removed.
 *
 * Returns `true` when a row actually changed — `false` means the id didn't match the required
 * status/scope (e.g. restoring a listing that isn't hidden), so the caller can report a no-op rather
 * than a silent success.
 */
export async function moderateListing(listingId: string, action: "restore" | "remove"): Promise<boolean> {
  return dbAdmin.transaction(async (tx) => {
    const target =
      action === "restore"
        ? and(eq(listings.id, listingId), eq(listings.status, "hidden"), eq(listings.scope, "public"))
        : // Exclude already-`removed` rows: a same-value UPDATE still counts as affected, which would
          // wrongly report a change for an already-resolved listing (PLA-869).
          and(eq(listings.id, listingId), eq(listings.scope, "public"), ne(listings.status, "removed"));
    const changed = await tx
      .update(listings)
      .set({ status: action === "restore" ? "active" : "removed" })
      .where(target)
      .returning({ id: listings.id });
    if (action === "restore" && changed.length > 0) {
      await tx.delete(listingFlags).where(eq(listingFlags.listingId, listingId));
    }
    return changed.length > 0;
  });
}
