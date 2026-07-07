import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { StrikeCrewRosterTable } from "./strike-crew-roster-table";

export const metadata: Metadata = {
  title: "Strike Crew Roster | Admin",
  description: "Members on strike crew, with departure date and role",
};

export default async function StrikeCrewRosterPage() {
  const { orgId } = await requireAdminContext();
  // Year from data (active camp year), never the server clock.
  const year = await getActiveCampYear(orgId);

  // Org-scoped on both the camp-year filter AND the profile join condition so a
  // shared user id can't leak rows across tenants.
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, memberCampYears.orgId)))
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isStrike, true)))
    .orderBy(asc(profiles.name));

  return (
    <div className="space-y-6">
      <PageHeader title="Strike crew roster" subtitle={`Members on strike crew · ${year}`} />
      <StrikeCrewRosterTable rows={rows} />
    </div>
  );
}
