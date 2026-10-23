import { logError } from "@/lib/errors/logger";
import { checkShelterGate } from "@/lib/gates";
import { fetchGateCheckInput } from "@/lib/gates/server";
import { createClient } from "@/lib/supabase/server";

import type { MemberShelterPageData } from "./member-shelter-page";

export async function getMemberShelterPageLegacy(userId: string, year: number): Promise<MemberShelterPageData> {
  const supabase = await createClient();
  // Get user's current shelter assignment for this year
  const { data: myAssignment, error: myAssignmentError } = await supabase
    .from("shelter_assignments")
    .select(`
      id,
      is_owner,
      shelter:shelters!inner(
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
        shelter_assignments(
          id,
          is_owner,
          status,
          profile:profiles!shelter_assignments_user_id_fkey(id, name)
        )
      )
    `)
    .eq("user_id", userId)
    .eq("shelter.year", year)
    // Invitations are shown separately; this query is for the user's current assignment.
    .in("status", ["pending", "confirmed"])
    // Prefer showing the owned shelter when multiple rows exist.
    .order("is_owner", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (myAssignmentError) {
    logError(myAssignmentError, { action: "memberShelterPage.myAssignment", userId: userId });
  }

  // Get available shelters to join
  const { data: availableShelters } = await supabase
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
      shelter_assignments(
        id,
        is_owner,
        profile:profiles!shelter_assignments_user_id_fkey(id, name)
      )
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Transform shelter data for cards
  interface ShelterData {
    id: string;
    name: string | null;
    shelter_type: string | null;
    rv_length_ft: number | null;
    rv_amperage: number | null;
    shelter_length_ft: number | null;
    shelter_width_ft: number | null;
    shelter_height_ft: number | null;
    needs_power: boolean | null;
    needs_pumping: boolean | null;
    shelter_description: string | null;
    max_occupants: number | null;
    shelter_assignments: Array<{
      id: string;
      is_owner: boolean | null;
      status?: string | null;
      profile: { id: string; name: string | null } | null;
    }>;
  }
  const transformShelter = (s: ShelterData) => ({
    id: s.id,
    name: s.name,
    shelter_type: s.shelter_type ?? "tent",
    rv_length_ft: s.rv_length_ft,
    rv_amperage: s.rv_amperage,
    shelter_length_ft: s.shelter_length_ft,
    shelter_width_ft: s.shelter_width_ft,
    shelter_height_ft: s.shelter_height_ft,
    needs_power: s.needs_power,
    needs_pumping: s.needs_pumping,
    shelter_description: s.shelter_description,
    max_occupants: s.max_occupants ?? 1,
    members: s.shelter_assignments.map((a) => ({
      id: a.profile?.id ?? "",
      name: a.profile?.name ?? "Unknown",
      is_owner: a.is_owner ?? false,
      assignment_id: a.id,
      status: a.status ?? "confirmed",
    })),
  });

  // Get pending invitations for this user (invitations TO them, not FROM them)
  const { data: pendingInvites } = await supabase
    .from("shelter_assignments")
    .select(`
      id,
      shelter:shelters(
        id,
        name,
        shelter_type,
        max_occupants,
        owner:profiles!shelters_owner_user_id_fkey(name)
      )
    `)
    .eq("user_id", userId)
    .eq("status", "invited")
    .eq("shelter.year", year);

  const gateInput = await fetchGateCheckInput(supabase, userId);
  return {
    currentShelter: myAssignment?.shelter ? transformShelter(myAssignment.shelter) : null,
    availableShelters: (availableShelters ?? []).map(transformShelter),
    pendingInvites: (pendingInvites ?? []).flatMap((invite) =>
      invite.shelter
        ? [
            {
              id: invite.id,
              shelter: {
                id: invite.shelter.id,
                name: invite.shelter.name,
                shelterType: invite.shelter.shelter_type,
                ownerName: invite.shelter.owner?.name ?? null,
              },
            },
          ]
        : [],
    ),
    shelterGate: checkShelterGate(gateInput),
  };
}
