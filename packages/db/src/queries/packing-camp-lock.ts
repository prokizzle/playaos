import { and, eq, isNull, sql } from "drizzle-orm";

import type { Tx } from "../plan-limits";
import { packingListItems } from "../schema/packing";

const CAMP_PREFIX = "camp:";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Canonical form of a packing slug: `camp:<uuid>` is lowercased so every writer and the
 * delete-by-slug cleanup agree on one spelling; any other slug passes through unchanged.
 * The reserved prefix matches case-insensitively, so `CAMP:<uuid>` cannot slip past the lock.
 * Returns null for a malformed `camp:` slug (prefix but not a uuid): no packing_list_items row
 * can ever match it, so callers skip the write rather than persist an unreachable tracking row.
 */
export function canonicalPackingSlug(slug: string): string | null {
  if (slug.slice(0, CAMP_PREFIX.length).toLowerCase() !== CAMP_PREFIX) return slug;
  const id = slug.slice(CAMP_PREFIX.length);
  return UUID_PATTERN.test(id) ? `${CAMP_PREFIX}${id.toLowerCase()}` : null;
}

/**
 * Advisory-lock key serializing a camp item's delete/upsert against status/placement writes for
 * its slug. `camp:<uuid>` is globally unique, so its key ignores the org; template-override slugs
 * repeat across orgs, so their key is org-scoped (pass `orgId`) to avoid cross-org contention.
 * Expects a canonical slug (see `canonicalPackingSlug`).
 */
export function packingCampItemLockKey(slug: string, orgId?: string): string {
  if (slug.startsWith(CAMP_PREFIX) || orgId === undefined) return `packing-camp-item:${slug}`;
  return `packing-camp-item:${orgId}:${slug}`;
}

/**
 * For a canonical standalone `camp:<uuid>` slug, take the camp-item lock and report whether the
 * item still exists; callers skip their status/placement write when it does not (it was deleted
 * concurrently). Any other slug is not lock-guarded and always returns true.
 */
export async function lockLiveCampItem(tx: Tx, slug: string): Promise<boolean> {
  if (!slug.startsWith(CAMP_PREFIX)) return true;
  const id = slug.slice(CAMP_PREFIX.length);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${packingCampItemLockKey(slug)}))`);
  const rows = await tx
    .select({ id: packingListItems.id })
    .from(packingListItems)
    // Standalone camp items only: a template-override row's identity is its overridesSlug, so a
    // `camp:<override-row-id>` slug must not count as live (it would create unreachable tracking).
    .where(and(eq(packingListItems.id, id), isNull(packingListItems.overridesSlug)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Advisory-lock key for one user's packing: the first half of the two-int year lock, whose second
 * half is the year itself. "Unpack everything" and every placement insert take that lock, so a
 * placement committed mid-reset cannot be left in a bag with its status reset to `have`
 * (playa-0i3qp.11.64). Taken after the camp-item locks (step 2b of the placement lock order).
 */
export function packingYearLockKey(supabaseUserId: string): string {
  return `packing-year:${supabaseUserId}`;
}

/**
 * Take one user's packing lock for one year. The two-int form keeps the year exact, so only users
 * whose 32-bit key hashes collide can share a lock, and only in the same year; its key space is
 * also separate from the one-key `hashtext` locks above.
 */
export async function lockPackingYear(tx: Tx, supabaseUserId: string, year: number): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${packingYearLockKey(supabaseUserId)}), ${year}::int)`);
}
