import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { adminTeamMembers, adminTeams, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { TeamCard } from "./team-card";
import { TeamForm } from "./team-form";
import { teamScopeCondition } from "./teams-scope";

export const metadata: Metadata = {
  title: "Admin Teams | Admin Settings",
};

function TeamsHeader({ description }: { description: string }) {
  return (
    <div>
      <h1 className="font-bold text-2xl text-base-content">Admin Teams</h1>
      <p className="mt-1 text-base-content/70">{description}</p>
    </div>
  );
}

export default async function TeamsSettingsPage() {
  const { orgId, profileId, role } = await requireAdminContext();

  // Team structure is a full-admin surface: delegated admins are sent back to the member portal.
  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() above admitted the caller and the role check kept full admins only.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <TeamsHeader description="Manage team structure, assign members, and define responsibilities." />
        <AdminScopeUnavailable scope={scope} action="/admin/settings/teams" feature="admin teams" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const scopeToken = eventScopeToken(scope);

  const teams = await dbAdmin
    .select()
    .from(adminTeams)
    .where(and(eq(adminTeams.orgId, orgId), teamScopeCondition(orgId, scope)))
    .orderBy(asc(adminTeams.name));

  // Memberships of the listed teams only, filtered in SQL and pinned to the org.
  const teamIds = teams.map((t) => t.id);
  const teamMemberRows =
    teamIds.length > 0
      ? await dbAdmin
          .select({
            id: adminTeamMembers.id,
            teamId: adminTeamMembers.teamId,
            userId: adminTeamMembers.userId,
            role: adminTeamMembers.role,
          })
          .from(adminTeamMembers)
          .where(and(eq(adminTeamMembers.orgId, orgId), inArray(adminTeamMembers.teamId, teamIds)))
      : [];

  // Fetch active member profiles for the member assignment search
  const activeMembers = await dbAdmin.query.profiles.findMany({
    where: and(eq(profiles.status, "active"), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true },
    orderBy: [asc(profiles.name)],
  });

  // Resolve member names for team member assignments
  const memberUserIds = new Set(teamMemberRows.map((m) => m.userId));

  const memberProfiles = activeMembers.filter((p) => memberUserIds.has(p.id));
  const profileMap = new Map(memberProfiles.map((p) => [p.id, p]));

  const teamsWithMembers = teams.map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    responsibilities: team.responsibilities,
    members: teamMemberRows
      .filter((m) => m.teamId === team.id)
      .map((m) => ({
        id: m.id,
        userId: m.userId,
        name: profileMap.get(m.userId)?.name ?? "Unknown",
        email: profileMap.get(m.userId)?.email ?? "",
        role: m.role ?? "member",
      })),
  }));

  const activeMemberList = activeMembers.map((m) => ({
    id: m.id,
    name: m.name ?? "Unknown",
    email: m.email,
  }));

  return (
    <div className="space-y-8">
      <TeamsHeader
        description={`Manage team structure, assign members, and define responsibilities for ${scopeLabel}.`}
      />

      {/* Keyed by the rendered scope: switching events resets the form and every card's edit state. */}
      <TeamForm key={scopeToken} scopeToken={scopeToken} />

      {teamsWithMembers.length === 0 ? (
        <div className="rounded-lg bg-base-100 p-8 text-center text-base-content/60 shadow">
          No teams for {scopeLabel}. Create one above to get started.
        </div>
      ) : (
        <div key={scopeToken} className="grid gap-6 md:grid-cols-2">
          {teamsWithMembers.map((team) => (
            <TeamCard key={team.id} team={team} activeMembers={activeMemberList} scopeToken={scopeToken} />
          ))}
        </div>
      )}
    </div>
  );
}
