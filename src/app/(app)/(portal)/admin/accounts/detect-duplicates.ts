"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, dismissedDuplicates, profiles } from "@/lib/drizzle/schema/schema";

export interface DuplicateProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string | null;
  role: string | null;
  clerkUserId: string | null;
  createdAt: string | null;
  applicationCount: number;
  campYears: number[];
}

export interface DuplicateGroup {
  normalizedName: string;
  profiles: DuplicateProfile[];
}

/**
 * Returns groups of profiles sharing a normalized full name, with application
 * stats per profile. Excludes "New User" orphans and fully-dismissed pairs.
 * Derives orgId internally from the admin session context.
 */
export async function detectDuplicates(): Promise<DuplicateGroup[]> {
  const { orgId } = await requireAdminContext();
  const [profileRows, appRows, dismissedRows] = await Promise.all([
    db
      .select({
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        email: profiles.email,
        status: profiles.status,
        role: profiles.role,
        clerkUserId: profiles.clerkUserId,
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
    db
      .select({
        userId: applications.userId,
        years: sql<number[]>`array_agg(DISTINCT ${applications.year} ORDER BY ${applications.year} DESC)`,
        applicationCount: sql<number>`count(*)::int`,
      })
      .from(applications)
      .where(eq(applications.orgId, orgId))
      .groupBy(applications.userId),
    db
      .select({ a: dismissedDuplicates.profileIdA, b: dismissedDuplicates.profileIdB })
      .from(dismissedDuplicates)
      .innerJoin(profiles, eq(profiles.id, dismissedDuplicates.profileIdA))
      .where(eq(profiles.orgId, orgId)),
  ]);

  // Build lookup maps for O(1) access
  const appsByProfile = new Map(appRows.map((r) => [r.userId, r]));

  // Key dismissed pairs by canonical "lower:upper" string to avoid incorrectly hiding
  // profile A from group A↔C just because pair A↔B was dismissed separately.
  const dismissedPairs = new Set(
    dismissedRows.map((d) => {
      const [lo, hi] = [d.a, d.b].sort();
      return `${lo}:${hi}`;
    }),
  );
  function isPairDismissed(idX: string, idY: string): boolean {
    const [lo, hi] = [idX, idY].sort();
    return dismissedPairs.has(`${lo}:${hi}`);
  }

  // Group profiles by normalized name (O(n) — push into existing array)
  const groups = new Map<string, typeof profileRows>();
  for (const row of profileRows) {
    let existing = groups.get(row.normalizedName);
    if (!existing) {
      existing = [];
      groups.set(row.normalizedName, existing);
    }
    existing.push(row);
  }

  const result: DuplicateGroup[] = [];

  for (const [normalizedName, members] of groups) {
    if (members.length < 2) continue;

    // Skip groups where every pair has been dismissed
    const hasUndismissedPair = members.some((a, i) => members.slice(i + 1).some((b) => !isPairDismissed(a.id, b.id)));
    if (!hasUndismissedPair) continue;

    result.push({
      normalizedName,
      profiles: members.map((m) => {
        const appStats = appsByProfile.get(m.id);
        return {
          id: m.id,
          firstName: m.firstName,
          lastName: m.lastName,
          email: m.email,
          status: m.status,
          role: m.role,
          clerkUserId: m.clerkUserId,
          createdAt: m.createdAt,
          applicationCount: appStats?.applicationCount ?? 0,
          campYears: appStats?.years ?? [],
        };
      }),
    });
  }

  return result.sort((a, b) => a.normalizedName.localeCompare(b.normalizedName));
}
