"use server";

import { and, count, eq, inArray, or, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { dismissedDuplicates, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";

/**
 * Lightweight counts for tab badge numbers.
 * Full data fetching is handled by individual tab server actions.
 * Derives orgId from the caller's session — do not pass orgId from client components.
 */
export async function getAccountCounts(): Promise<
  Result<{ duplicateCount: number; attentionCount: number; orphanCount: number }>
> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const [duplicateCount, attentionCount, orphanCount] = await Promise.all([
        getDuplicateCount(orgId),
        getAttentionCount(orgId),
        getOrphanCount(orgId),
      ]);
      return { duplicateCount, attentionCount, orphanCount };
    },
    { action: "getAccountCounts" },
  );
}

/**
 * Count profiles that share a normalized full name with at least one other profile,
 * excluding "New User" orphans and dismissed pairs.
 */
async function getDuplicateCount(orgId: string): Promise<number> {
  // Get all dismissed pairs scoped to this org (join on profileIdA to get orgId)
  const dismissed = await db
    .select({ a: dismissedDuplicates.profileIdA, b: dismissedDuplicates.profileIdB })
    .from(dismissedDuplicates)
    .innerJoin(profiles, eq(profiles.id, dismissedDuplicates.profileIdA))
    .where(eq(profiles.orgId, orgId));

  // Key by canonical "lower:upper" pair string — dismissing A↔B doesn't hide A from A↔C groups
  const dismissedPairs = new Set(
    dismissed.map((d) => {
      const [lo, hi] = [d.a, d.b].sort();
      return `${lo}:${hi}`;
    }),
  );
  function isPairDismissed(idX: string, idY: string): boolean {
    const [lo, hi] = [idX, idY].sort();
    return dismissedPairs.has(`${lo}:${hi}`);
  }

  // Find profiles sharing a normalized name (case-insensitive first+last)
  const rows = await db
    .select({
      id: profiles.id,
      normalizedName: sql<string>`lower(trim(${profiles.firstName}) || ' ' || trim(${profiles.lastName}))`,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`NOT (lower(${profiles.firstName}) = 'new' AND lower(${profiles.lastName}) = 'user')`,
      ),
    );

  // Group by normalized name; count profiles in groups that have at least one undismissed pair
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const name = row.normalizedName;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)?.push(row.id);
  }

  let duplicateProfileCount = 0;
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    // Count only profiles that actually participate in at least one undismissed pair,
    // so mixed groups (some pairs dismissed, some not) are counted accurately.
    const unresolvedIds = new Set<string>();
    ids.forEach((a, i) => {
      ids.slice(i + 1).forEach((b) => {
        if (!isPairDismissed(a, b)) {
          unresolvedIds.add(a);
          unresolvedIds.add(b);
        }
      });
    });
    duplicateProfileCount += unresolvedIds.size;
  }

  return duplicateProfileCount;
}

/**
 * Count profiles stuck in a wrong state:
 * - registered + role=admin (locked out of dashboard)
 * - registered + role=member (imported but never onboarded)
 * - "New User" name profiles that have a clerkUserId (have signed in but placeholder name remains)
 */
async function getAttentionCount(orgId: string): Promise<number> {
  const result = await db
    .select({ value: count() })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        or(
          and(eq(profiles.status, "registered"), inArray(profiles.role, ["admin", "member"])),
          and(
            sql`lower(${profiles.firstName}) = 'new'`,
            sql`lower(${profiles.lastName}) = 'user'`,
            sql`${profiles.clerkUserId} IS NOT NULL`,
          ),
        ),
      ),
    );

  return result[0]?.value ?? 0;
}

/**
 * Count orphan profiles: placeholder "New User" name, never signed in (no clerkUserId).
 */
async function getOrphanCount(orgId: string): Promise<number> {
  const result = await db
    .select({ value: count() })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
        sql`${profiles.clerkUserId} IS NULL`,
      ),
    );

  return result[0]?.value ?? 0;
}
