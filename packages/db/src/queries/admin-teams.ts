import { and, eq, inArray } from "drizzle-orm";

import { dbAdmin } from "../client";
import { adminTeamMembers, adminTeams } from "../schema/admin-teams";

/**
 * Admin team names a set of profiles belong to for a given org/year (PLA-1127 —
 * replaces the old free-text profiles.admin_title). Keyed by profile id; profiles
 * with no team membership are absent from the map.
 */
export async function getAdminTeamNamesByProfile(
  orgId: string,
  year: number,
  profileIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (profileIds.length === 0) return map;

  const rows = await dbAdmin
    .select({ userId: adminTeamMembers.userId, name: adminTeams.name })
    .from(adminTeamMembers)
    // admin_team_members.team_id -> admin_teams.id has no composite org_id FK, so scope the
    // join explicitly — a malformed cross-org row must not leak another org's team name.
    .innerJoin(adminTeams, and(eq(adminTeams.id, adminTeamMembers.teamId), eq(adminTeams.orgId, orgId)))
    .where(
      and(eq(adminTeamMembers.orgId, orgId), eq(adminTeams.year, year), inArray(adminTeamMembers.userId, profileIds)),
    )
    .orderBy(adminTeams.name);

  for (const row of rows) {
    const names = map.get(row.userId) ?? [];
    names.push(row.name);
    map.set(row.userId, names);
  }
  return map;
}

/** Formats team names into the display label that previously came from profiles.admin_title. */
export function formatAdminTeamLabel(names: string[] | undefined): string | null {
  return names && names.length > 0 ? names.join(", ") : null;
}
