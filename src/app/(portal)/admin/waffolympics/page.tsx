import { Clipboard, Flag, Medal, Package, Trophy, Users } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { EventRoles } from "./event-roles";
import { EventsList } from "./events-list";
import { MedalTracker } from "./medal-tracker";
import { TeamRoster } from "./team-roster";

export const metadata: Metadata = {
  title: "WaffOlympics | Admin",
  description: "Plan teams, events, and roles for WaffOlympics",
};

export default async function WaffOlympicsPage() {
  const supabase = await createClient();
  const currentYear = new Date().getFullYear();

  // Fetch teams with members
  const { data: teamsRaw } = await supabase
    .from("waffolympics_teams")
    .select(`
      *,
      members:waffolympics_team_members(
        id,
        role,
        user:profiles(id, name, email)
      )
    `)
    .eq("year", currentYear)
    .eq("is_active", true)
    .order("name");
  const teams = (teamsRaw ?? []).map((t) => ({
    ...t,
    members: t.members.map((m) => ({ ...m, user: { ...m.user, name: m.user.name ?? "Unknown" } })),
  }));

  // Fetch events
  const { data: events } = await supabase
    .from("waffolympics_events")
    .select("*")
    .eq("year", currentYear)
    .eq("is_active", true)
    .order("scheduled_time", { ascending: true });

  // Fetch medals inventory
  const { data: medals } = await supabase.from("waffolympics_medals").select("*").eq("year", currentYear);

  // Fetch roles
  const { data: rolesRaw } = await supabase.from("waffolympics_roles").select(`
      *,
      user:profiles(id, name),
      event:waffolympics_events(id, name)
    `);
  const roles = (rolesRaw ?? []).map((r) => ({
    ...r,
    user: r.user ? { ...r.user, name: r.user.name ?? "Unknown" } : { id: "", name: "Unknown" },
  }));

  // Fetch attending user_ids from member_camp_years, then profiles
  const { data: attendingCampYears } = await supabase
    .from("member_camp_years")
    .select("user_id")
    .eq("year", currentYear);
  const attendingIds = attendingCampYears?.map((cy) => cy.user_id) ?? [];

  const { data: allMembersRaw } =
    attendingIds.length > 0
      ? await supabase.from("profiles").select("id, name, email").in("id", attendingIds).order("name")
      : { data: [] };
  const allMembers = (allMembersRaw ?? []).map((m) => ({ ...m, name: m.name ?? "Unknown" }));

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Trophy className="h-6 w-6 text-warning" />
          WaffOlympics {currentYear}
        </h1>
        <p className="mt-1 text-base-content/60">Plan teams, events, and roles</p>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Teams</span>
            </div>
            <p className="font-bold text-2xl">{teams?.length ?? 0}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Flag className="h-5 w-5 text-secondary" />
              <span className="text-base-content/60 text-sm">Events</span>
            </div>
            <p className="font-bold text-2xl">{events?.length ?? 0}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-warning" />
              <span className="text-base-content/60 text-sm">Medals Ordered</span>
            </div>
            <p className="font-bold text-2xl">{medals?.reduce((sum, m) => sum + (m.quantity_ordered ?? 0), 0) ?? 0}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Clipboard className="h-5 w-5 text-info" />
              <span className="text-base-content/60 text-sm">Volunteers</span>
            </div>
            <p className="font-bold text-2xl">{roles?.filter((r) => r.user_id).length ?? 0}</p>
          </div>
        </div>
      </div>

      {/* Team Roster */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Users className="h-5 w-5 text-primary" />
          Team Roster
        </h2>
        <TeamRoster teams={teams} allMembers={allMembers} />
      </section>

      {/* Events */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Flag className="h-5 w-5 text-secondary" />
          Events
        </h2>
        <EventsList events={events ?? []} />
      </section>

      {/* Medal Ordering */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Medal className="h-5 w-5 text-warning" />
          Medal Ordering
        </h2>
        <MedalTracker medals={medals ?? []} />
      </section>

      {/* Event Roles */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Clipboard className="h-5 w-5 text-info" />
          Event Roles
        </h2>
        <EventRoles roles={roles} events={events ?? []} allMembers={allMembers} />
      </section>
    </div>
  );
}
