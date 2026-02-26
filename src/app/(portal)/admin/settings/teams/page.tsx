import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import { TeamCard } from "./team-card";
import { TeamForm } from "./team-form";

export const metadata: Metadata = {
  title: "Admin Teams | Admin Settings",
};

export default async function TeamsSettingsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

  if (!profile || !["admin", "super_admin"].includes(profile.role ?? "")) {
    redirect("/member/dashboard");
  }

  const params = await searchParams;
  const currentYear = new Date().getFullYear();
  const selectedYear = params.year ? Number(params.year) : currentYear;

  // Fetch available years for the year selector
  const { data: campYears } = await supabase.from("camp_years").select("year").order("year", { ascending: false });

  const yearOptions = campYears?.map((y) => y.year) ?? [currentYear];
  if (!yearOptions.includes(selectedYear)) {
    yearOptions.unshift(selectedYear);
  }

  // Fetch teams with members for the selected year
  const { data: teams } = await supabase
    .from("admin_teams")
    .select("id, name, description, responsibilities, admin_team_members(id, user_id, role)")
    .eq("year", selectedYear)
    .order("name");

  // Fetch active member profiles for the member assignment search
  const { data: activeMembers } = await supabase
    .from("profiles")
    .select("id, name, email")
    .eq("status", "active")
    .order("name");

  // Resolve member names for team member assignments
  const memberUserIds = new Set(
    (teams ?? []).flatMap((t) =>
      (t.admin_team_members as { id: string; user_id: string; role: string }[]).map((m) => m.user_id),
    ),
  );

  const memberProfiles = (activeMembers ?? []).filter((p) => memberUserIds.has(p.id));
  const profileMap = new Map(memberProfiles.map((p) => [p.id, p]));

  const teamsWithMembers = (teams ?? []).map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    responsibilities: team.responsibilities,
    members: (team.admin_team_members as { id: string; user_id: string; role: string }[]).map((m) => ({
      id: m.id,
      userId: m.user_id,
      name: profileMap.get(m.user_id)?.name ?? "Unknown",
      email: profileMap.get(m.user_id)?.email ?? "",
      role: m.role ?? "member",
    })),
  }));

  const activeMemberList = (activeMembers ?? []).map((m) => ({
    id: m.id,
    name: m.name ?? "Unknown",
    email: m.email,
  }));

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-2xl text-base-content">Admin Teams</h1>
          <p className="mt-1 text-base-content/70">
            Manage team structure, assign members, and define responsibilities for each year.
          </p>
        </div>

        {/* Year selector */}
        <form className="flex items-center gap-2">
          <label htmlFor="year-select" className="font-medium text-base-content/60 text-sm">
            Year
          </label>
          <select
            id="year-select"
            name="year"
            defaultValue={selectedYear}
            className="select select-bordered select-sm"
            onChange={(e) => {
              const url = new URL(window.location.href);
              url.searchParams.set("year", e.target.value);
              window.location.href = url.toString();
            }}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </form>
      </div>

      <TeamForm year={selectedYear} />

      {teamsWithMembers.length === 0 ? (
        <div className="py-12 text-center text-base-content/60">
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
