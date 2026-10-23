import Link from "next/link";
import { redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { clearShelterPlacement, updateShelterPlacement } from "../actions";
import { ShelterMap, type ShelterMapActions } from "./shelter-map";

export default async function ShelterMapPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  const year = new Date().getFullYear();
  const shelters = await getPlayaos(memberToken).shelters.listAdmin(year);
  const transformedShelters = shelters
    .map((s) => ({
      id: s.id,
      name: s.name,
      shelter_type: s.shelter_type,
      rv_length_ft: s.rv_length_ft,
      map_x: s.map_x,
      map_y: s.map_y,
      owner_name: s.owner_name,
    }))
    .sort(
      (left, right) =>
        left.shelter_type.localeCompare(right.shelter_type) || (left.name ?? "").localeCompare(right.name ?? ""),
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/shelters" className="btn btn-ghost btn-sm print:hidden">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <PageHeader
          title="Shelter Placement Map"
          subtitle={`Drag shelters onto the grid to plan camp layout for ${year}`}
        />
      </div>

      <ShelterMap
        shelters={transformedShelters}
        actions={{ updateShelterPlacement, clearShelterPlacement } satisfies ShelterMapActions}
      />
    </div>
  );
}
