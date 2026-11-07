import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listEventBuildWeekRoster } from "@playa-os/portal-data/queries/event-logistics";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { type BuildWeekRosterRow, BuildWeekRosterTable } from "./build-week-roster-table";

export const metadata: Metadata = {
  title: "Build Week Roster | Admin",
  description: "Members confirmed for build week, with arrival date and role",
};

async function loadBuildWeekRoster(orgId: string, scope: RenderableEventScope): Promise<BuildWeekRosterRow[]> {
  // Event path: confirmed + attending participants of the selected event, with no role filter, in the
  // same build window as the hub's event headcount (ADR-132).
  if (scope.kind === "event") return listEventBuildWeekRoster(orgId, scope.event.id);

  // Annual path (no event for the year): the camp-year rows for the scope's year.
  // Org-scoped on both sides: the camp-year filter AND the profile join condition
  // are pinned to orgId so a shared user id can't leak rows across tenants.
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      buildArrivalDate: memberCampYears.buildArrivalDate,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, memberCampYears.orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, scope.year),
        eq(memberCampYears.isBuildWeek, true),
      ),
    )
    .orderBy(asc(profiles.name));
}

export default async function BuildWeekRosterPage() {
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <PageHeader title="Build week roster" subtitle="Members confirmed for build week" />
        <AdminScopeUnavailable scope={scope} action="/admin/roster/build-week" feature="the build week roster" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const rows = await loadBuildWeekRoster(orgId, scope);

  return (
    <div className="space-y-6">
      <PageHeader title="Build week roster" subtitle={`Members confirmed for build week · ${scopeLabel}`} />
      {/* Keyed by the rendered scope: the table keeps its page index across soft navigations, so a
          switch to a smaller event would otherwise land on an empty page. */}
      <BuildWeekRosterTable key={eventScopeToken(scope)} rows={rows} />
    </div>
  );
}
