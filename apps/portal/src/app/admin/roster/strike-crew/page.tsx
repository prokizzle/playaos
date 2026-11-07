import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listEventStrikeCrewRoster } from "@playa-os/portal-data/queries/event-logistics";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { type StrikeCrewRosterRow, StrikeCrewRosterTable } from "./strike-crew-roster-table";

export const metadata: Metadata = {
  title: "Strike Crew Roster | Admin",
  description: "Members on strike crew, with departure date and role",
};

async function loadStrikeCrewRoster(orgId: string, scope: RenderableEventScope): Promise<StrikeCrewRosterRow[]> {
  // Event path: confirmed + attending participants of the selected event, with no role filter, in the
  // same strike window as the hub's event headcount (ADR-132).
  if (scope.kind === "event") return listEventStrikeCrewRoster(orgId, scope.event.id);

  // Annual path (no event for the year): the camp-year rows for the scope's year.
  // Org-scoped on both the camp-year filter AND the profile join condition so a
  // shared user id can't leak rows across tenants.
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, memberCampYears.orgId)))
    .where(
      and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, scope.year), eq(memberCampYears.isStrike, true)),
    )
    .orderBy(asc(profiles.name));
}

export default async function StrikeCrewRosterPage() {
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <PageHeader title="Strike crew roster" subtitle="Members on strike crew" />
        <AdminScopeUnavailable scope={scope} action="/admin/roster/strike-crew" feature="the strike crew roster" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const rows = await loadStrikeCrewRoster(orgId, scope);

  return (
    <div className="space-y-6">
      <PageHeader title="Strike crew roster" subtitle={`Members on strike crew · ${scopeLabel}`} />
      {/* Keyed by the rendered scope: the table keeps its page index across soft navigations, so a
          switch to a smaller event would otherwise land on an empty page. */}
      <StrikeCrewRosterTable key={eventScopeToken(scope)} rows={rows} />
    </div>
  );
}
