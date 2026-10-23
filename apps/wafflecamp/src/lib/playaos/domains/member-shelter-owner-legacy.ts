import {
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  normalizeShelterUpdateForValidation,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { ConflictError, NotFoundError, unwrap, unwrapMutation, ValidationError } from "@/lib/errors";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { getProfileById } from "@/lib/queries";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";
import { createClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/types/database";

import type { MemberShelterCreate, MemberShelterUpdate } from "./member-shelters";

export async function createMemberShelterLegacy(userId: string, input: MemberShelterCreate) {
  const supabase = await createClient();
  const {
    shelterType,
    name,
    maxOccupants,
    rvLengthFt,
    rvAmperage,
    shelterLengthFt,
    shelterWidthFt,
    shelterHeightFt,
    needsPower,
    needsPumping,
    shelterDescription,
    year,
  } = input;
  // Check if user already owns a shelter this year
  const { data: existingShelter, error: existingShelterError } = await supabase
    .from("shelters")
    .select("id")
    .eq("owner_user_id", userId)
    .eq("year", year)
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (existingShelterError) throw new Error(existingShelterError.message);

  if (existingShelter) {
    throw new ConflictError("You already have a shelter registered for this year");
  }

  // Create shelter (unique constraint on owner_user_id + year prevents duplicates from race conditions)
  const result = await supabase
    .from("shelters")
    .insert({
      owner_user_id: userId,
      name,
      shelter_type: shelterType,
      rv_length_ft: rvLengthFt,
      rv_amperage: rvAmperage,
      shelter_length_ft: shelterLengthFt,
      shelter_width_ft: shelterWidthFt,
      shelter_height_ft: shelterHeightFt,
      needs_power: needsPower,
      needs_pumping: needsPumping,
      shelter_description: shelterDescription || null,
      max_occupants: maxOccupants,
      year,
    })
    .select()
    .single();

  // Handle unique constraint violation (race condition: two rapid submissions)
  if (result.error?.code === "23505") {
    throw new ConflictError("You already have a shelter registered for this year");
  }
  const shelter = unwrap(result, "Shelter");

  // Create owner assignment
  const assignmentResult = await supabase.from("shelter_assignments").insert({
    shelter_id: shelter.id,
    user_id: userId,
    is_owner: true,
    status: "confirmed",
  });
  unwrapMutation(assignmentResult);

  // Recalculate fees if RV/trailer - RV fees are add-ons (not base dues)
  if (isRvType(shelterType as ShelterType) && rvAmperage) {
    const fees = await calculateMemberFees(userId, shelterType, rvAmperage, null);
    await updateMemberFees(userId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
  }

  // Notify admins opted into logistics notifications
  const { data: profile } = await getProfileById(supabase, userId, "name");
  notifyAdminsOfMemberChange({
    memberName: profile?.name || "A member",
    memberId: userId,
    changeType: "Shelter",
    changeDetails: [`Registered a new ${shelterType} shelter: "${name}"`],
  });

  return { shelterId: shelter.id };
}

export async function updateMemberShelterLegacy(userId: string, shelterId: string, data: MemberShelterUpdate) {
  const supabase = await createClient();

  // Verify user owns this shelter
  const { data: shelter } = await supabase
    .from("shelters")
    .select(
      "id, owner_user_id, shelter_type, shelter_length_ft, shelter_width_ft, shelter_height_ft, shelter_description",
    )
    .eq("id", shelterId)
    .single();

  if (!shelter) throw new ConflictError("Shelter not found");
  if (shelter.owner_user_id !== userId) throw new ConflictError("You can only edit your own shelter");

  // Validate update data via DBC contract
  const shelterType = shelter.shelter_type as ShelterType;
  const validationData = normalizeShelterUpdateForValidation(shelterType, shelter, data);
  assertValidShelterUpdate(shelterType, validationData);

  // Build update object (only include fields the client sent; avoid clobbering with defaults)
  const updates: TablesUpdate<"shelters"> = {};
  if (data.name !== undefined) {
    const trimmed = data.name?.trim();
    updates.name = trimmed ? trimmed : null;
  }
  if (data.max_occupants !== undefined) updates.max_occupants = data.max_occupants;

  // Only update RV fields if it's an RV/trailer
  if (isRvType(shelterType)) {
    if (data.rv_length_ft !== undefined) updates.rv_length_ft = data.rv_length_ft;
    if (data.rv_amperage !== undefined) updates.rv_amperage = data.rv_amperage;

    // Recalculate fees if amperage changed - RV fees are add-ons
    if (data.rv_amperage) {
      const fees = await calculateMemberFees(userId, "rv", data.rv_amperage, null);
      await updateMemberFees(userId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
    }
  }

  // Update dimension fields for dimensioned shelter types
  if (isDimensionedType(shelterType)) {
    if (data.shelter_length_ft !== undefined) updates.shelter_length_ft = data.shelter_length_ft;
    if (data.shelter_width_ft !== undefined) updates.shelter_width_ft = data.shelter_width_ft;
    if (data.shelter_height_ft !== undefined) updates.shelter_height_ft = data.shelter_height_ft;
  }

  // Update vehicle-specific fields
  if (["car", "truck", "van"].includes(shelter.shelter_type)) {
    if (data.needs_power !== undefined) updates.needs_power = data.needs_power;
    if (data.needs_pumping !== undefined) updates.needs_pumping = data.needs_pumping;
  }

  // "other" type needs description
  if (shelter.shelter_type === "other" && data.shelter_description !== undefined) {
    updates.shelter_description = data.shelter_description ?? null;
  }

  if (Object.keys(updates).length === 0) {
    throw new ValidationError("No fields to update");
  }

  const { error } = await supabase.from("shelters").update(updates).eq("id", shelterId);

  if (error) throw new Error(error.message);

  // Notify admins opted into logistics notifications
  const { data: profile } = await getProfileById(supabase, userId, "name");
  notifyAdminsOfMemberChange({
    memberName: profile?.name || "A member",
    memberId: userId,
    changeType: "Shelter",
    changeDetails: [`Updated their ${shelter.shelter_type} shelter`],
  });
}

export async function deleteMemberShelterLegacy(userId: string, shelterId: string) {
  const supabase = await createClient();

  // Verify user owns this shelter
  const { data: shelter } = await supabase
    .from("shelters")
    .select("id, owner_user_id, shelter_type, rv_amperage, name")
    .eq("id", shelterId)
    .single();

  if (!shelter) throw new NotFoundError("Shelter not found");
  if (shelter.owner_user_id !== userId) throw new ConflictError("You can only delete your own shelter");

  // Clean up RV/trailer addon fee assignment
  if (isRvType(shelter.shelter_type as ShelterType)) {
    const feeDeleteResult = await supabase
      .from("fee_assignments")
      .delete()
      .eq("user_id", userId)
      .eq("fee_type", "addon")
      .eq("year", new Date().getFullYear());
    unwrapMutation(feeDeleteResult);
  }

  // Delete shelter (assignments cascade)
  const { error } = await supabase.from("shelters").delete().eq("id", shelterId);
  if (error) throw new Error(error.message);

  // Notify admins
  const { data: profile } = await getProfileById(supabase, userId, "name");
  notifyAdminsOfMemberChange({
    memberName: profile?.name || "A member",
    memberId: userId,
    changeType: "Shelter",
    changeDetails: [`Deleted their ${shelter.shelter_type} shelter "${shelter.name || "Unnamed"}"`],
  });

  return { shelterType: shelter.shelter_type };
}
