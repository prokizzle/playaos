"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applications, dismissedDuplicates, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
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
  /** The shared normalized name, the two fuzzy names, or the shared email for an email group. */
  normalizedName: string;
  /** Distance 0 = identical names or a shared email; 1–2 = fuzzy near-duplicates (Levenshtein). */
  distance: number;
  /** What the profiles share: a name (exact or fuzzy) or a case-insensitive email. */
  matchedBy: "name" | "email";
  profiles: DuplicateProfile[];
}

/**
 * Returns groups of profiles that are likely duplicates within the same org.
 *
 * Three detection strategies are combined:
 * 1. Exact: profiles sharing the same normalized full name (distance 0).
 * 2. Fuzzy: profiles whose concatenated first+last name differs by ≤2 edits,
 *    detected via the `find_potential_member_duplicates` SQL function (PLA-345).
 * 3. Email: profiles sharing a case-insensitive email under any name (playa-0i3qp.11.77). An
 *    anonymous embed submit always creates its own profile (ADR-060 allows duplicate emails), so a
 *    second submit under another name is only findable by email.
 *
 * Dismissed pairs (stored in dismissed_duplicates) are excluded from all three. An email group
 * offers only pairs no name match reported and nobody dismissed: the whole group when every pair
 * qualifies, otherwise one two-profile group per remaining pair.
 */
export async function detectDuplicates(): Promise<DuplicateGroup[]> {
  const { orgId } = await requireAdminContext();

  const [profileRows, appRows, dismissedRows, fuzzyPairRows] = await Promise.all([
    dbAdmin
      .select({
        id: profiles.id,
        orgId: profiles.orgId,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        email: profiles.email,
        status: profiles.status,
        role: profiles.role,
        supabaseUserId: profiles.supabaseUserId,
        createdAt: profiles.createdAt,
        normalizedName: sql<string>`lower(trim(${profiles.firstName}) || ' ' || trim(${profiles.lastName}))`,
        normalizedEmail: sql<string | null>`nullif(lower(trim(${profiles.email})), '')`,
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
    const hasUndismissedPair = members.some((a, i) => members.slice(i + 1).some((b) => !isPairDismissed(a.id, b.id)));
    if (!hasUndismissedPair) continue;
    result.push({ normalizedName, distance: 0, matchedBy: "name", profiles: members.map(toProfile) });
  }

  // --- Fuzzy matches: pairs with distance 1–2 from find_potential_member_duplicates ---
  // Track pairs already surfaced as exact matches so we don't double-report distance-0 pairs.
  const exactPairKeys = new Set<string>();
  for (const [, members] of exactGroups) {
    if (members.length < 2) continue;
    for (const key of pairKeys(members)) exactPairKeys.add(key);
  }
  // Every pair a name group reported, so an email group adds only what names missed.
  const namePairKeys = new Set(exactPairKeys);

  for (const pair of fuzzyPairRows) {
    if (pair.distance === 0) continue; // already handled by exact-match group
    if (isPairDismissed(pair.profile_id_a, pair.profile_id_b)) continue;
    const [lo, hi] = [pair.profile_id_a, pair.profile_id_b].sort((a, b) => a.localeCompare(b));
    if (exactPairKeys.has(`${lo}:${hi}`)) continue;

    const profA = profileById.get(pair.profile_id_a);
    const profB = profileById.get(pair.profile_id_b);
    if (!profA || !profB) continue;

    namePairKeys.add(`${lo}:${hi}`);
    result.push({
      normalizedName: `${pair.name_a} / ${pair.name_b}`,
      distance: pair.distance,
      matchedBy: "name",
      profiles: [toProfile(profA), toProfile(profB)],
    });
  }

  // --- Email matches: same org, same case-insensitive email, any name ---
  // Keyed by org as well, so rows from two orgs never share a group even if the query widened.
  const emailGroups = new Map<string, typeof profileRows>();
  for (const row of profileRows) {
    if (row.orgId !== orgId || !row.normalizedEmail) continue;
    const key = row.normalizedEmail;
    const existing = emailGroups.get(key) ?? [];
    emailGroups.set(key, [...existing, row]);
  }

  for (const [normalizedEmail, members] of emailGroups) {
    if (members.length < 2) continue;
    const pairs = memberPairs(members);
    const eligible = pairs.filter(([a, b]) => !namePairKeys.has(pairKey(a.id, b.id)) && !isPairDismissed(a.id, b.id));
    if (eligible.length === 0) continue;
    // A card offers merge and dismiss across all of its profiles. When some pairs were already
    // reported by name or dismissed, emit only the remaining pairs, so no card re-offers them.
    const groups = eligible.length === pairs.length ? [members] : eligible;
    for (const group of groups) {
      result.push({ normalizedName: normalizedEmail, distance: 0, matchedBy: "email", profiles: group.map(toProfile) });
    }
  }

  return result.sort(
    (a, b) =>
      a.distance - b.distance ||
      // Name matches first, then email-only matches.
      Number(a.matchedBy === "email") - Number(b.matchedBy === "email") ||
      a.normalizedName.localeCompare(b.normalizedName),
  );
}

/** Every pair of profiles in a group, each once. */
function memberPairs<T>(members: readonly T[]): [T, T][] {
  return members.flatMap((a, i) => members.slice(i + 1).map((b): [T, T] => [a, b]));
}

/** The order-independent `lo:hi` key for a pair of profile ids. */
function pairKey(idX: string, idY: string): string {
  const [lo, hi] = [idX, idY].sort((x, y) => x.localeCompare(y));
  return `${lo}:${hi}`;
}

/** Sorted `lo:hi` keys for every pair of profiles in a group. */
function pairKeys(members: readonly { id: string }[]): string[] {
  return memberPairs(members).map(([a, b]) => pairKey(a.id, b.id));
}
