import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, shelters } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { ShelterMap } from "./shelter-map";
export default async function ShelterMapPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();
  await requireEventFeature("ShelterManagement", "admin");

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/shelters" aria-label="Back to shelters">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <h1 className="font-bold text-3xl">Shelter Placement Map</h1>
        </div>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable the map.</p>
        </Card>
      </div>
    );
  }
  const year = activeYear.year;

  // V1: scope JOIN to orgId so a cross-tenant ownerUserId cannot leak owner_name.
  const shelterRows = await dbAdmin
    .select({
      id: shelters.id,
      name: shelters.name,
      shelter_type: shelters.shelterType,
      rv_length_ft: shelters.rvLengthFt,
      map_x: shelters.mapX,
      map_y: shelters.mapY,
      owner_name: profiles.name,
    })
    .from(shelters)
    .leftJoin(profiles, and(eq(shelters.ownerUserId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
    .orderBy(asc(shelters.shelterType), asc(shelters.name));

  const transformedShelters = shelterRows.map((s) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelter_type,
    rv_length_ft: s.rv_length_ft,
    map_x: s.map_x,
    map_y: s.map_y,
    owner_name: s.owner_name || "Unknown",
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm" className="print:hidden">
          <Link href="/admin/shelters" aria-label="Back to shelters">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        <div>
          <h1 className="font-bold text-3xl">Shelter Placement Map</h1>
          <p className="text-base-content/60">Drag shelters onto the grid to plan camp layout for {year}</p>
        </div>
      </div>

      <Card noPadding>
        <ShelterMap shelters={transformedShelters} />
      </Card>
    </div>
  );
}
