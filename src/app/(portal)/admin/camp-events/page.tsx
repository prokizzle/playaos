import { and, asc, eq, inArray } from "drizzle-orm";
import { Clipboard, Flag, Medal, Package, Trophy, Users } from "lucide-react";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  campGamesEvents,
  campGamesMedals,
  campGamesRoles,
  campGamesTeamMembers,
  campGamesTeams,
  memberCampYears,
  profiles,
} from "@/lib/drizzle/schema/schema";

import { EventRoles } from "./event-roles";
import { EventsList } from "./events-list";
import { MedalTracker } from "./medal-tracker";
import { TeamRoster } from "./team-roster";

export const metadata: Metadata = {
  title: "Camp Events | Admin",
  description: "Plan teams, events, and roles for camp events (e.g. games, workshops)",
};

export default async function CampEventsPage() {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Fetch teams
  const teamsData = await db
    .select({
      id: campGamesTeams.id,
      name: campGamesTeams.name,
      year: campGamesTeams.year,
      color: campGamesTeams.color,
      mascot: campGamesTeams.mascot,
      isActive: campGamesTeams.isActive,
      orgId: campGamesTeams.orgId,
    })
    .from(campGamesTeams)
    .where(
      and(
        eq(campGamesTeams.orgId, orgId),
        eq(campGamesTeams.year, currentYear),
        eq(campGamesTeams.isActive, true),
      ),
    )
    .orderBy(asc(campGamesTeams.name));

  // Fetch team members with profiles
  const teamIds = teamsData.map((t) => t.id);
  const teamMembersRaw =
    teamIds.length > 0
      ? await db
          .select({
            memberId: campGamesTeamMembers.id,
            teamId: campGamesTeamMembers.teamId,
            role: campGamesTeamMembers.role,
            profileId: profiles.id,
            profileName: profiles.name,
            profileEmail: profiles.email,
          })
          .from(campGamesTeamMembers)
          .leftJoin(profiles, eq(campGamesTeamMembers.userId, profiles.id))
          .where(inArray(campGamesTeamMembers.teamId, teamIds))
      : [];

  const teams = teamsData.map((t) => ({
    ...t,
    members: teamMembersRaw
      .filter((m) => m.teamId === t.id)
      .map((m) => ({
        id: m.memberId,
        role: m.role,
        user: {
          id: m.profileId ?? "",
          name: m.profileName ?? "Unknown",
          email: m.profileEmail ?? "",
        },
      })),
  }));

  // Fetch events
  const events = await db
    .select()
    .from(campGamesEvents)
    .where(
      and(eq(campGamesEvents.orgId, orgId), eq(campGamesEvents.year, currentYear), eq(campGamesEvents.isActive, true)),
    )
    .orderBy(asc(campGamesEvents.scheduledTime));

  // Fetch medals inventory
  const medals = await db
    .select()
    .from(campGamesMedals)
    .where(and(eq(campGamesMedals.orgId, orgId), eq(campGamesMedals.year, currentYear)));

  // Fetch roles with profile and event
  const rolesRaw = await db
    .select({
      id: campGamesRoles.id,
      roleType: campGamesRoles.roleType,
      notes: campGamesRoles.notes,
      profileId: profiles.id,
      profileName: profiles.name,
      eventId: campGamesEvents.id,
      eventName: campGamesEvents.name,
    })
    .from(campGamesRoles)
    .leftJoin(profiles, eq(campGamesRoles.userId, profiles.id))
    .leftJoin(campGamesEvents, eq(campGamesRoles.eventId, campGamesEvents.id))
    .where(eq(campGamesRoles.orgId, orgId));

  const roles = rolesRaw.map((r) => ({
    id: r.id,
    role_type: r.roleType,
    notes: r.notes,
    user: r.profileId ? { id: r.profileId, name: r.profileName ?? "Unknown" } : { id: "", name: "Unknown" },
    event: r.eventId ? { id: r.eventId, name: r.eventName ?? "" } : null,
  }));

  // Fetch attending user_ids from member_camp_years, then profiles
  const attendingCampYears = await db
    .select({ userId: memberCampYears.userId })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, currentYear)));

  const attendingIds = attendingCampYears.map((cy) => cy.userId);

  const allMembersRaw =
    attendingIds.length > 0
      ? await db
          .select({ id: profiles.id, name: profiles.name, email: profiles.email })
          .from(profiles)
          .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingIds)))
          .orderBy(asc(profiles.name))
      : [];

  const allMembers = allMembersRaw.map((m) => ({ ...m, name: m.name ?? "Unknown" }));

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Trophy className="h-6 w-6 text-warning" />
          Camp Events {currentYear}
        </h1>
        <p className="mt-1 text-base-content/60">Plan teams, events, and roles (not all camps have games)</p>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Teams</span>
            </div>
            <p className="font-bold text-2xl">{teams.length}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Flag className="h-5 w-5 text-secondary" />
              <span className="text-base-content/60 text-sm">Events</span>
            </div>
            <p className="font-bold text-2xl">{events.length}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-warning" />
              <span className="text-base-content/60 text-sm">Medals Ordered</span>
            </div>
            <p className="font-bold text-2xl">{medals.reduce((sum, m) => sum + (m.quantityOrdered ?? 0), 0)}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Clipboard className="h-5 w-5 text-info" />
              <span className="text-base-content/60 text-sm">Volunteers</span>
            </div>
            <p className="font-bold text-2xl">{roles.filter((r) => r.user?.id).length}</p>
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
        <EventsList events={events} />
      </section>

      {/* Medal Ordering */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Medal className="h-5 w-5 text-warning" />
          Medal Ordering
        </h2>
        <MedalTracker medals={medals} />
      </section>

      {/* Event Roles */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Clipboard className="h-5 w-5 text-info" />
          Event Roles
        </h2>
        <EventRoles roles={roles} events={events} allMembers={allMembers} />
      </section>
    </div>
  );
}
