import Link from "next/link";

import { ArrowLeft } from "lucide-react";

import { createClient } from "@/lib/supabase/server";

import { ShelterMap } from "./shelter-map";

export default async function ShelterMapPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: shelters } = await supabase
    .from("shelters")
    .select(`
      id,
      name,
      shelter_type,
      rv_length_ft,
      map_x,
      map_y,
      owner:profiles!shelters_owner_user_id_fkey(name)
    `)
    .eq("year", year)
    .order("shelter_type")
    .order("name");

  const transformedShelters =
    shelters?.map((s) => ({
      id: s.id,
      name: s.name,
      shelter_type: s.shelter_type,
      rv_length_ft: s.rv_length_ft,
      map_x: s.map_x,
      map_y: s.map_y,
      owner_name: s.owner?.name || "Unknown",
    })) || [];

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

      <ShelterMap shelters={transformedShelters} />
    </div>
  );
}
