import { dbAdmin } from "@playa-os/db/client";
import { adminTeamMembers, adminTeams } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { teamScopeCondition } from "@/app/admin/settings/teams/teams-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Admin team names per profile for a rendered scope (ADR-132, #2352 review). Unlike
 * `getAdminTeamNamesByProfile`, which keys on the year alone, an event reads only that event's
 * teams plus legacy year-keyed teams whose provenance is that event (`teamScopeCondition`), so two
 * events sharing a year never show each other's teams. The annual path reads the year's event-less
 * teams. Profiles with no team in scope are absent from the map.
 */
export async function getScopeTeamNamesByProfile(
  orgId: string,
  scope: RenderableEventScope,
  profileIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (profileIds.length === 0) return new Map();

  const rows = await dbAdmin
    .select({ userId: adminTeamMembers.userId, name: adminTeams.name })
    .from(adminTeamMembers)
    // No composite org FK on team_id: scope the join so a malformed cross-org row cannot leak a name.
    .innerJoin(adminTeams, and(eq(adminTeams.id, adminTeamMembers.teamId), eq(adminTeams.orgId, orgId)))
    .where(
      and(
        eq(adminTeamMembers.orgId, orgId),
        teamScopeCondition(orgId, scope),
        inArray(adminTeamMembers.userId, [...profileIds]),
      ),
    )
    .orderBy(adminTeams.name);

  return rows.reduce(
    (map, row) => map.set(row.userId, [...(map.get(row.userId) ?? []), row.name]),
    new Map<string, string[]>(),
  );
}
