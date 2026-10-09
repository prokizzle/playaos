import { dbAdmin } from "@playa-os/db/client";
import { applications, dismissedDuplicates, profiles } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";

export interface DuplicateProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  status: string | null;
  role: string | null;
  supabaseUserId: string | null;
  createdAt: string | null;
  applicationCount: number;
  campYears: number[];
}

export interface DuplicateGroup {
  normalizedName: string;
  /** Distance 0 = identical names; 1–2 = fuzzy near-duplicates (Levenshtein). */
  distance: number;
  profiles: DuplicateProfile[];
}

/**
 * Returns groups of profiles that are likely duplicates within the same org.
 *
 * Two detection strategies are combined:
 * 1. Exact: profiles sharing the same normalized full name (distance 0).
 * 2. Fuzzy: profiles whose concatenated first+last name differs by ≤2 edits,
 *    detected via the `find_potential_member_duplicates` SQL function (PLA-345).
 *
 * Dismissed pairs (stored in dismissed_duplicates) are excluded from both.
 */
export async function detectDuplicates(orgId: string): Promise<DuplicateGroup[]> {
  const [profileRows, appRows, dismissedRows, fuzzyPairRows] = await Promise.all([
    dbAdmin
      .select({
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        email: profiles.email,
        status: profiles.status,
        role: profiles.role,
        supabaseUserId: profiles.supabaseUserId,
        createdAt: profiles.createdAt,
        normalizedName: sql<string>`lower(trim(${profiles.firstName}) || ' ' || trim(${profiles.lastName}))`,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          sql`NOT (lower(${profiles.firstName}) = 'new' AND lower(${profiles.lastName}) = 'user')`,
        ),
      ),
    dbAdmin
      .select({
        userId: applications.userId,
        years: sql<number[]>`array_agg(DISTINCT ${applications.year} ORDER BY ${applications.year} DESC)`,
        applicationCount: sql<number>`count(*)::int`,
      })
      .from(applications)
      .where(eq(applications.orgId, orgId))
      .groupBy(applications.userId),
    dbAdmin
      .select({ a: dismissedDuplicates.profileIdA, b: dismissedDuplicates.profileIdB })
      .from(dismissedDuplicates)
      .where(eq(dismissedDuplicates.orgId, orgId)),
    dbAdmin.execute<{ profile_id_a: string; profile_id_b: string; name_a: string; name_b: string; distance: number }>(
      sql`SELECT * FROM find_potential_member_duplicates(${orgId}::uuid)`,
    ),
  ]);

  const appsByProfile = new Map(appRows.map((r) => [r.userId, r]));
  const profileById = new Map(profileRows.map((r) => [r.id, r]));

  const dismissedPairs = new Set(
    dismissedRows.map((d) => {
      const [lo, hi] = [d.a, d.b].sort((a, b) => a.localeCompare(b));
      return `${lo}:${hi}`;
    }),
  );
  function isPairDismissed(idX: string, idY: string): boolean {
    const [lo, hi] = [idX, idY].sort((a, b) => a.localeCompare(b));
    return dismissedPairs.has(`${lo}:${hi}`);
  }

  function toProfile(row: (typeof profileRows)[number]): DuplicateProfile {
    const appStats = appsByProfile.get(row.id);
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      status: row.status,
      role: row.role,
      supabaseUserId: row.supabaseUserId,
      createdAt: row.createdAt,
      applicationCount: appStats?.applicationCount ?? 0,
      campYears: appStats?.years ?? [],
    };
  }

  const result: DuplicateGroup[] = [];

  // --- Exact matches: group by normalized name (distance 0) ---
  const exactGroups = new Map<string, typeof profileRows>();
  for (const row of profileRows) {
    let existing = exactGroups.get(row.normalizedName);
    if (!existing) {
      existing = [];
      exactGroups.set(row.normalizedName, existing);
    }
    existing.push(row);
  }

  for (const [normalizedName, members] of exactGroups) {
    if (members.length < 2) continue;
    // API consumers render pairs. Returning a whole group would resurrect a
    // dismissed pair whenever either profile still matched a third member.
    for (let i = 0; i < members.length; i++) {
      for (const other of members.slice(i + 1)) {
        if (isPairDismissed(members[i].id, other.id)) continue;
        result.push({ normalizedName, distance: 0, profiles: [toProfile(members[i]), toProfile(other)] });
      }
    }
  }

  // --- Fuzzy matches: pairs with distance 1–2 from find_potential_member_duplicates ---
  // Track pairs already surfaced as exact matches so we don't double-report distance-0 pairs.
  const exactPairKeys = new Set<string>();
  for (const [, members] of exactGroups) {
    if (members.length < 2) continue;
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const [lo, hi] = [members[i].id, members[j].id].sort((a, b) => a.localeCompare(b));
        exactPairKeys.add(`${lo}:${hi}`);
      }
    }
  }

  for (const pair of fuzzyPairRows) {
    if (pair.distance === 0) continue; // already handled by exact-match group
    if (isPairDismissed(pair.profile_id_a, pair.profile_id_b)) continue;
    const [lo, hi] = [pair.profile_id_a, pair.profile_id_b].sort((a, b) => a.localeCompare(b));
    if (exactPairKeys.has(`${lo}:${hi}`)) continue;

    const profA = profileById.get(pair.profile_id_a);
    const profB = profileById.get(pair.profile_id_b);
    if (!profA || !profB) continue;

    result.push({
      normalizedName: `${pair.name_a} / ${pair.name_b}`,
      distance: pair.distance,
      profiles: [toProfile(profA), toProfile(profB)],
    });
  }

  return result.sort((a, b) => a.distance - b.distance || a.normalizedName.localeCompare(b.normalizedName));
}
