"use server";

import { dbAdmin } from "@playa-os/db/client";
import { dismissedDuplicates, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, count, eq, inArray, or, sql } from "drizzle-orm";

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
 * Count duplicate groups (exact-name + fuzzy) that have at least one undismissed pair.
 * Matches the group count shown in the duplicates tab list.
 */
async function getDuplicateCount(orgId: string): Promise<number> {
  const [dismissed, profileRows, fuzzyPairRows] = await Promise.all([
    dbAdmin
      .select({ a: dismissedDuplicates.profileIdA, b: dismissedDuplicates.profileIdB })
      .from(dismissedDuplicates)
      .where(eq(dismissedDuplicates.orgId, orgId)),
    dbAdmin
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
      ),
    dbAdmin.execute<{ profile_id_a: string; profile_id_b: string; distance: number }>(
      sql`SELECT profile_id_a, profile_id_b, distance FROM find_potential_member_duplicates(${orgId}::uuid)`,
    ),
  ]);

  const dismissedPairs = new Set(
    dismissed.map((d) => {
      const [lo, hi] = [d.a, d.b].sort((a, b) => a.localeCompare(b));
      return `${lo}:${hi}`;
    }),
  );
  function isPairDismissed(idX: string, idY: string): boolean {
    const [lo, hi] = [idX, idY].sort((a, b) => a.localeCompare(b));
    return dismissedPairs.has(`${lo}:${hi}`);
  }

  // Count exact-name groups with at least one undismissed pair.
  const exactGroups = new Map<string, string[]>();
  for (const row of profileRows) {
    if (!exactGroups.has(row.normalizedName)) exactGroups.set(row.normalizedName, []);
    exactGroups.get(row.normalizedName)?.push(row.id);
  }
  let groupCount = 0;
  const exactPairKeys = new Set<string>();
  for (const ids of exactGroups.values()) {
    if (ids.length < 2) continue;
    const hasUndismissed = ids.some((a, i) => ids.slice(i + 1).some((b) => !isPairDismissed(a, b)));
    if (!hasUndismissed) continue;
    groupCount++;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const [lo, hi] = [ids[i], ids[j]].sort((a, b) => a.localeCompare(b));
        exactPairKeys.add(`${lo}:${hi}`);
      }
    }
  }

  // Count fuzzy pairs (distance 1–2) not already in exact-name groups.
  for (const pair of fuzzyPairRows) {
    if (pair.distance === 0) continue;
    if (isPairDismissed(pair.profile_id_a, pair.profile_id_b)) continue;
    const [lo, hi] = [pair.profile_id_a, pair.profile_id_b].sort((a, b) => a.localeCompare(b));
    if (exactPairKeys.has(`${lo}:${hi}`)) continue;
    groupCount++;
  }

  return groupCount;
}

/**
 * Count profiles stuck in a wrong state:
 * - registered + role=admin (locked out of dashboard)
 * - registered + role=member (imported but never onboarded)
 * - "New User" name profiles that have a supabaseUserId (have signed in but placeholder name remains)
 */
async function getAttentionCount(orgId: string): Promise<number> {
  const result = await dbAdmin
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
            sql`${profiles.supabaseUserId} IS NOT NULL`,
          ),
        ),
      ),
    );

  return result[0]?.value ?? 0;
}

/**
 * Count orphan profiles: placeholder "New User" name, never signed in (no supabaseUserId).
 */
async function getOrphanCount(orgId: string): Promise<number> {
  const result = await dbAdmin
    .select({ value: count() })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
        sql`${profiles.supabaseUserId} IS NULL`,
      ),
    );

  return result[0]?.value ?? 0;
}
