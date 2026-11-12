import { and, eq, inArray, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { adminTeamMembers, adminTeams } from "../schema/admin-teams";
import { legacyCampYearDetails } from "../schema/event-migration";

/**
 * The scope a team read is for (ADR-132, playa-0i3qp.11.2.66). See {@link adminTeamScopeCondition}.
 */
export type AdminTeamScope = { kind: "event"; eventId: string } | { kind: "annual"; year: number };

/** The team scope of a request scope whose event carries its id as `event.id`. */
export function adminTeamScopeOf(
  scope: { kind: "event"; event: { id: string } } | { kind: "annual"; year: number },
): AdminTeamScope {
  return scope.kind === "event" ? { kind: "event", eventId: scope.event.id } : { kind: "annual", year: scope.year };
}

/**
 * The admin teams a scope owns (ADR-132, playa-0i3qp.11.2.66), for every team read and by-id write:
 *
 * - Event path: teams stamped with the event, plus legacy year-keyed teams (no `event_id`) whose
 *   year is this event's camp-year provenance, the same rule as the gate bulk read (ADR-128). The
 *   provenance subquery is pinned to `orgId`.
 * - Annual path: the year's event-less teams.
 *
 * Two events of one year never see each other's teams, and an annual read never sees an event's.
 * Callers still add `eq(adminTeams.orgId, orgId)`; this predicate only narrows by scope. Raw SQL
 * with a fixed `lcy` alias keeps the subquery's columns out of relational-query aliasing, which
 * rewrites every Drizzle column to the root table.
 */
export function adminTeamScopeCondition(orgId: string, scope: AdminTeamScope): SQL {
  // The same rows as annualRows(adminTeams, year), in the text the portal team queries pin.
  if (scope.kind === "annual") return sql`(${adminTeams.eventId} is null and ${adminTeams.year} = ${scope.year})`;
  const legacyYearMatches = sql`exists (
    select 1 from ${legacyCampYearDetails} lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${scope.eventId} and lcy.source_year = ${adminTeams.year}
  )`;
  return sql`(${adminTeams.eventId} = ${scope.eventId} or (${adminTeams.eventId} is null and ${legacyYearMatches}))`;
}

/**
 * Admin team names a set of profiles belong to in a scope (PLA-1127 — replaces the old free-text
 * profiles.admin_title). Keyed by profile id; profiles with no team in scope are absent from the map.
 */
export async function getAdminTeamNamesByProfile(
  orgId: string,
  scope: AdminTeamScope,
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
      and(
        eq(adminTeamMembers.orgId, orgId),
        adminTeamScopeCondition(orgId, scope),
        inArray(adminTeamMembers.userId, profileIds),
      ),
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
