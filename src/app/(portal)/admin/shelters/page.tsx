import Link from "next/link";

import { Map as MapIcon } from "lucide-react";

import { SheltersTable } from "@/components/admin/shelters-table";
import { createClient } from "@/lib/supabase/server";

export default async function AdminSheltersPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: shelters } = await supabase
    .from("shelters")
    .select(`
      id,
      name,
      shelter_type,
      rv_length_ft,
      rv_amperage,
      shelter_length_ft,
      shelter_width_ft,
      shelter_height_ft,
      needs_power,
      needs_pumping,
      shelter_description,
      max_occupants,
      owner_user_id,
      owner:profiles!shelters_owner_user_id_fkey(name),
      shelter_assignments(
        id,
        is_owner,
        status,
        profile:profiles!shelter_assignments_user_id_fkey(id, name)
      )
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Fetch RV dues payment status for shelter owners
  const { data: duesStatus } = await supabase
    .from("member_dues_status")
    .select("user_id, has_paid_rv_dues, owns_rv_shelter");
  const rvDuesMap = new Map(
    (duesStatus || [])
      .filter(
        (d: { user_id: string | null; owns_rv_shelter: boolean | null }) => d.owns_rv_shelter && d.user_id !== null,
      )
      .map((d: { user_id: string | null; has_paid_rv_dues: boolean | null }) => [
        d.user_id as string,
        d.has_paid_rv_dues ?? false,
      ]),
  );

  const transformedShelters =
    shelters?.map((s) => ({
      id: s.id,
      name: s.name,
      shelter_type: s.shelter_type,
      rv_length_ft: s.rv_length_ft ?? null,
      rv_amperage: s.rv_amperage ?? null,
      shelter_length_ft: s.shelter_length_ft ?? null,
      shelter_width_ft: s.shelter_width_ft ?? null,
      shelter_height_ft: s.shelter_height_ft ?? null,
      needs_power: s.needs_power ?? false,
      needs_pumping: s.needs_pumping ?? false,
      shelter_description: s.shelter_description ?? null,
      max_occupants: s.max_occupants ?? 1,
      rv_dues_paid:
        s.shelter_type === "rv" || s.shelter_type === "trailer" ? (rvDuesMap.get(s.owner_user_id) ?? false) : null,
      owner_name: s.owner?.name || "Unknown",
      members: s.shelter_assignments.map(
        (a: {
          id: string;
          is_owner: boolean | null;
          status: string | null;
          profile: { id: string; name: string | null } | null;
        }) => ({
          assignment_id: a.id,
          id: a.profile?.id ?? "",
          name: a.profile?.name ?? "Unknown",
          is_owner: a.is_owner ?? false,
          status: a.status ?? "pending",
        }),
      ),
    })) || [];

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <Link href="/admin/shelters/map" className="btn btn-primary btn-sm">
          <MapIcon className="mr-2 h-4 w-4" />
          Placement Map
        </Link>
      </div>
      <SheltersTable shelters={transformedShelters} />
    </div>
  );
}
