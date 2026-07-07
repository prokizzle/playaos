import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { BuildWeekRosterTable } from "./build-week-roster-table";

export const metadata: Metadata = {
  title: "Build Week Roster | Admin",
  description: "Members confirmed for build week, with arrival date and role",
};

export default async function BuildWeekRosterPage() {
  const { orgId } = await requireAdminContext();
  // Year from the org's active camp year (the PLA-681 helper); it falls back to
  // the calendar year only when the org has no active camp-year row at all.
  const year = await getActiveCampYear(orgId);

  // Org-scoped on both sides: the camp-year filter AND the profile join condition
  // are pinned to orgId so a shared user id can't leak rows across tenants.
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      buildArrivalDate: memberCampYears.buildArrivalDate,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, memberCampYears.orgId)))
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isBuildWeek, true)))
    .orderBy(asc(profiles.name));

  return (
    <div className="space-y-6">
      <PageHeader title="Build week roster" subtitle={`Members confirmed for build week · ${year}`} />
      <BuildWeekRosterTable rows={rows} />
    </div>
  );
}
