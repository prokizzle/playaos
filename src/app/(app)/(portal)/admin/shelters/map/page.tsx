import Link from "next/link";

import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles, shelters } from "@/lib/drizzle/schema/schema";

import { ShelterMap } from "./shelter-map";

export default async function ShelterMapPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const shelterRows = await db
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
    .leftJoin(profiles, eq(shelters.ownerUserId, profiles.id))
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
        <Link href="/admin/shelters" className="btn btn-ghost btn-sm print:hidden">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-bold text-3xl">Shelter Placement Map</h1>
          <p className="text-base-content/60">Drag shelters onto the grid to plan camp layout for {year}</p>
        </div>
      </div>

      <SectionCard noPadding>
        <ShelterMap shelters={transformedShelters} />
      </SectionCard>
    </div>
  );
}
