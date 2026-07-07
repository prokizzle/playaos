import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { adminTeamMembers, adminTeams, campYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { TeamCard } from "./team-card";
import { TeamForm } from "./team-form";
export const metadata: Metadata = {
  title: "Admin Teams | Admin Settings",
};

export default async function TeamsSettingsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { orgId, role } = await requireOrgContext();

  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  const params = await searchParams;
  const currentYear = new Date().getFullYear();
  const requestedYear = params.year ? Number(params.year) : currentYear;
  const selectedYear = Number.isFinite(requestedYear) ? requestedYear : currentYear;

  // Fetch available years for the year selector
  const campYearRows = await dbAdmin.query.campYears.findMany({
    where: eq(campYears.orgId, orgId),
    columns: { year: true },
    orderBy: (cy, { desc }) => [desc(cy.year)],
  });

  const yearOptions = campYearRows.map((y) => y.year);
  if (!yearOptions.includes(selectedYear)) {
    yearOptions.unshift(selectedYear);
  }

  // Fetch teams for the selected year
  const teams = await dbAdmin.query.adminTeams.findMany({
    where: and(eq(adminTeams.year, selectedYear), eq(adminTeams.orgId, orgId)),
    orderBy: [asc(adminTeams.name)],
  });

  // Fetch team members for all teams
  const teamIds = teams.map((t) => t.id);
  const teamMemberRows =
    teamIds.length > 0
      ? await dbAdmin.query.adminTeamMembers
          .findMany({
            where: and(eq(adminTeamMembers.orgId, orgId)),
            columns: { id: true, teamId: true, userId: true, role: true },
          })
          .then((rows) => rows.filter((r) => teamIds.includes(r.teamId)))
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-bold text-2xl text-base-content">Admin Teams</h1>
          <p className="mt-1 text-base-content/70">
            Manage team structure, assign members, and define responsibilities for each year.
          </p>
        </div>

        {/* Year selector */}
        <form className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <label htmlFor="year-select" className="font-medium text-base-content/60 text-sm">
            Year
          </label>
          <select
            id="year-select"
            name="year"
            defaultValue={selectedYear}
            className="select select-bordered select-sm bg-base-200"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" type="submit">
            Apply
          </Button>
        </form>
      </div>

      <TeamForm year={selectedYear} />

      {teamsWithMembers.length === 0 ? (
        <div className="rounded-lg bg-base-100 p-8 text-center text-base-content/60 shadow">
          No teams for {selectedYear}. Create one above to get started.
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {teamsWithMembers.map((team) => (
            <TeamCard key={team.id} team={team} activeMembers={activeMemberList} />
          ))}
        </div>
      )}
    </div>
  );
}
