"use server";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { assertValidShelterUpdate, isDimensionedType, isRvType, type ShelterType } from "@/lib/contracts/shelters";
import { createClient } from "@/lib/supabase/server";

export async function approveShelterAssignment(assignmentId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("shelter_assignments").update({ status: "confirmed" }).eq("id", assignmentId);

  if (error) return { error: error.message };

  invalidate.adminShelters();
  return { success: true };
}

export async function removeShelterAssignment(assignmentId: string) {
  const supabase = await createClient();

  // Fetch assignment before deleting so we can sync the user's contact
  const { data: assignment } = await supabase
    .from("shelter_assignments")
    .select("user_id")
    .eq("id", assignmentId)
    .single();

  const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);

  if (error) return { error: error.message };

  if (assignment?.user_id) {
    identifyFromDb(assignment.user_id);
    track(assignment.user_id, EVENTS.SHELTER_ASSIGNMENT_REMOVED, { assignmentId });
  }

  invalidate.adminShelters();
  return { success: true };
}

export async function adminAssignToShelter(shelterId: string, userId: string) {
  const supabase = await createClient();

  // Check if already assigned
  const { data: existing } = await supabase
    .from("shelter_assignments")
    .select("id")
    .eq("shelter_id", shelterId)
    .eq("user_id", userId)
    .single();

  if (existing) return { error: "Member is already assigned to this shelter" };

  const { error } = await supabase.from("shelter_assignments").insert({
    shelter_id: shelterId,
    user_id: userId,
    is_owner: false,
    status: "confirmed",
  });

  if (error) return { error: error.message };

  invalidate.adminShelters();
  identifyFromDb(userId);
  track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId });
  return { success: true };
}

export async function updateShelterPlacement(shelterId: string, mapX: number, mapY: number) {
  const supabase = await createClient();

  const { error } = await supabase.from("shelters").update({ map_x: mapX, map_y: mapY }).eq("id", shelterId);

  if (error) return { error: error.message };

  invalidate.adminShelters();
  return { success: true };
}

export async function clearShelterPlacement(shelterId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("shelters").update({ map_x: null, map_y: null }).eq("id", shelterId);

  if (error) return { error: error.message };

  invalidate.adminShelters();
  return { success: true };
}

export async function updateShelter(
  shelterId: string,
  data: {
    name?: string | null;
    max_occupants?: number;
    rv_length_ft?: number | null;
    rv_amperage?: number | null;
    shelter_length_ft?: number | null;
    shelter_width_ft?: number | null;
    shelter_height_ft?: number | null;
    needs_power?: boolean;
    needs_pumping?: boolean;
    shelter_description?: string | null;
  },
) {
  const supabase = await createClient();

  // Get shelter type to apply conditional field logic
  const { data: shelter } = await supabase.from("shelters").select("shelter_type").eq("id", shelterId).single();

  if (!shelter) return { error: "Shelter not found" };

  // Validate update data via DBC contract
  try {
    assertValidShelterUpdate(shelter.shelter_type as ShelterType, data);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Validation failed" };
  }

  const updates: Record<string, unknown> = {
    name: data.name || null,
    max_occupants: data.max_occupants || 1,
  };

  if (isRvType(shelter.shelter_type as ShelterType)) {
    updates.rv_length_ft = data.rv_length_ft;
    updates.rv_amperage = data.rv_amperage;
  }

  if (isDimensionedType(shelter.shelter_type as ShelterType)) {
    updates.shelter_length_ft = data.shelter_length_ft;
    updates.shelter_width_ft = data.shelter_width_ft;
    updates.shelter_height_ft = data.shelter_height_ft;
  }

  if (["car", "truck", "van"].includes(shelter.shelter_type)) {
    updates.needs_power = data.needs_power ?? false;
    updates.needs_pumping = data.needs_pumping ?? false;
  }

  if (shelter.shelter_type === "other") {
    updates.shelter_description = data.shelter_description ?? null;
  }

  const { error } = await supabase.from("shelters").update(updates).eq("id", shelterId);

  if (error) return { error: error.message };

  // Sync the shelter owner's contact — their shelter_type property may have changed
  const { data: ownerShelter } = await supabase.from("shelters").select("owner_user_id").eq("id", shelterId).single();
  if (ownerShelter?.owner_user_id) {
    identifyFromDb(ownerShelter.owner_user_id);
  }

  invalidate.adminShelters();
  return { success: true };
}

export async function adminDeleteShelter(shelterId: string) {
  const supabase = await createClient();

  // Fetch shelter to get owner and type for fee cleanup
  const { data: shelter } = await supabase
    .from("shelters")
    .select("id, owner_user_id, shelter_type")
    .eq("id", shelterId)
    .single();

  if (!shelter) return { error: "Shelter not found" };

  // Clean up RV/trailer addon fee assignment for the owner
  if (isRvType(shelter.shelter_type as ShelterType) && shelter.owner_user_id) {
    await supabase
      .from("fee_assignments")
      .delete()
      .eq("user_id", shelter.owner_user_id)
      .eq("fee_type", "addon")
      .eq("year", new Date().getFullYear());
  }

  // Delete shelter (assignments cascade)
  const { error } = await supabase.from("shelters").delete().eq("id", shelterId);

  if (error) return { error: error.message };

  invalidate.adminShelters();
  return { success: true };
}
