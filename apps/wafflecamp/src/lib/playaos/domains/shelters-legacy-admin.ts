import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import {
  assertValidAssignmentStatus,
  assertValidAssignmentTransition,
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  normalizeShelterUpdateForValidation,
  type ShelterAssignmentStatus,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { ActionError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { requireAuth, unwrap, unwrapMutation } from "@/lib/errors/helpers";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type ShelterUpdate = Database["public"]["Tables"]["shelters"]["Update"];
type ServiceClient = ReturnType<typeof createServiceClient>;

async function requireAdminCaller(): Promise<{ userId: string; supabase: ServiceClient }> {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);
  return { userId: user.id, supabase };
}

async function getShelterOccupancy(
  supabase: ServiceClient,
  shelterId: string,
): Promise<{ maxOccupants: number; currentCount: number; year: number; shelterType: string }> {
  const [{ data: shelter, error }, { count, error: countError }] = await Promise.all([
    supabase.from("shelters").select("id, max_occupants, year, shelter_type").eq("id", shelterId).single(),
    supabase
      .from("shelter_assignments")
      .select("id", { count: "exact", head: true })
      .eq("shelter_id", shelterId)
      .in("status", ["pending", "invited", "confirmed"]),
  ]);

  if (error || !shelter) {
    throw new NotFoundError("Shelter");
  }
  if (countError) {
    throw new ActionError(countError.message, "DATABASE");
  }

  return {
    maxOccupants: shelter.max_occupants ?? 1,
    currentCount: count ?? 0,
    year: shelter.year,
    shelterType: shelter.shelter_type,
  };
}

async function assertCapacity(
  supabase: ServiceClient,
  shelterId: string,
  options?: { forceOverCapacity?: boolean },
): Promise<void> {
  const { maxOccupants, currentCount } = await getShelterOccupancy(supabase, shelterId);
  if (currentCount >= maxOccupants && !options?.forceOverCapacity) {
    throw new ConflictError(`Shelter is at capacity (${currentCount}/${maxOccupants}). Confirm to force assign.`);
  }
}

export async function approveShelterAssignment(assignmentId: string): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: assignment, error: fetchError } = await supabase
    .from("shelter_assignments")
    .select("id, status, user_id")
    .eq("id", assignmentId)
    .single();

  if (fetchError || !assignment) {
    throw new NotFoundError("Shelter assignment");
  }

  if (assignment.status === "confirmed") {
    return;
  }

  assertValidAssignmentTransition(assignment.status as ShelterAssignmentStatus, "confirmed");

  const { error } = await supabase.from("shelter_assignments").update({ status: "confirmed" }).eq("id", assignmentId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  if (assignment.user_id) {
    identifyFromDb(assignment.user_id);
    track(assignment.user_id, EVENTS.SHELTER_ASSIGNMENT_APPROVED, { assignmentId });
  }
}

export async function removeShelterAssignment(assignmentId: string): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: assignment } = await supabase
    .from("shelter_assignments")
    .select("user_id")
    .eq("id", assignmentId)
    .single();

  const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  if (assignment?.user_id) {
    identifyFromDb(assignment.user_id);
    track(assignment.user_id, EVENTS.SHELTER_ASSIGNMENT_REMOVED, { assignmentId });
  }
}

export async function adminAssignToShelter(
  shelterId: string,
  userId: string,
  options?: { forceOverCapacity?: boolean },
): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: existing } = await supabase
    .from("shelter_assignments")
    .select("id")
    .eq("shelter_id", shelterId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existing) {
    throw new ConflictError("Member is already assigned to this shelter");
  }

  await assertCapacity(supabase, shelterId, options);

  const { error } = await supabase.from("shelter_assignments").insert({
    shelter_id: shelterId,
    user_id: userId,
    is_owner: false,
    status: "confirmed",
  });

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  identifyFromDb(userId);
  track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId });
}

export async function adminMoveAssignment(
  userId: string,
  toShelterId: string,
  options?: { forceOverCapacity?: boolean },
): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: targetShelter } = await supabase.from("shelters").select("id, year").eq("id", toShelterId).single();

  if (!targetShelter) {
    throw new NotFoundError("Shelter");
  }

  const { data: existingOnTarget } = await supabase
    .from("shelter_assignments")
    .select("id")
    .eq("shelter_id", toShelterId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingOnTarget) {
    throw new ConflictError("Member is already assigned to this shelter");
  }

  await assertCapacity(supabase, toShelterId, options);

  // Remove any current-year assignments for this user (owned shelters keep existing owner rows
  // only when they're on a different shelter — ownership transfer is a separate action).
  const { data: currentAssignments } = await supabase
    .from("shelter_assignments")
    .select("id, is_owner, shelter_id, shelters!inner(year)")
    .eq("user_id", userId)
    .eq("shelters.year", targetShelter.year);

  const rows = currentAssignments ?? [];
  if (rows.some((row) => row.is_owner)) {
    throw new ConflictError(
      "Member owns a shelter this year. Transfer ownership or delete that shelter before moving them.",
    );
  }

  // Insert onto the target first so a failure leaves the prior assignment intact.
  const insertResult = await supabase
    .from("shelter_assignments")
    .insert({
      shelter_id: toShelterId,
      user_id: userId,
      is_owner: false,
      status: "confirmed",
    })
    .select("id")
    .single();

  if (insertResult.error || !insertResult.data) {
    throw new ActionError(insertResult.error?.message ?? "Failed to create assignment", "DATABASE");
  }

  const newAssignmentId = insertResult.data.id;
  const priorIds = rows.map((row) => row.id);
  if (priorIds.length > 0) {
    const { error: deleteError } = await supabase.from("shelter_assignments").delete().in("id", priorIds);
    if (deleteError) {
      await supabase.from("shelter_assignments").delete().eq("id", newAssignmentId);
      throw new ActionError(deleteError.message, "DATABASE");
    }
  }

  identifyFromDb(userId);
  track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId: toShelterId, moved: true });
}

export async function adminTransferOwnership(shelterId: string, newOwnerUserId: string): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: shelter } = await supabase
    .from("shelters")
    .select("id, owner_user_id, shelter_type, rv_amperage, year")
    .eq("id", shelterId)
    .single();

  if (!shelter) {
    throw new NotFoundError("Shelter");
  }

  if (shelter.owner_user_id === newOwnerUserId) {
    throw new ConflictError("Member is already the shelter owner");
  }

  const { data: assignment } = await supabase
    .from("shelter_assignments")
    .select("id, is_owner, status")
    .eq("shelter_id", shelterId)
    .eq("user_id", newOwnerUserId)
    .maybeSingle();

  if (!assignment) {
    const insertResult = await supabase
      .from("shelter_assignments")
      .insert({
        shelter_id: shelterId,
        user_id: newOwnerUserId,
        is_owner: true,
        status: "confirmed",
      })
      .select("id, is_owner, status")
      .single();
    unwrap(insertResult, "Shelter assignment");
  } else {
    const { error: promoteError } = await supabase
      .from("shelter_assignments")
      .update({ is_owner: true, status: "confirmed" })
      .eq("id", assignment.id);
    if (promoteError) {
      throw new ActionError(promoteError.message, "DATABASE");
    }
  }

  if (shelter.owner_user_id) {
    const { error: demoteError } = await supabase
      .from("shelter_assignments")
      .update({ is_owner: false })
      .eq("shelter_id", shelterId)
      .eq("user_id", shelter.owner_user_id);
    if (demoteError) {
      throw new ActionError(demoteError.message, "DATABASE");
    }
  }

  const { error: shelterError } = await supabase
    .from("shelters")
    .update({ owner_user_id: newOwnerUserId })
    .eq("id", shelterId);

  if (shelterError) {
    throw new ActionError(shelterError.message, "DATABASE");
  }

  if (isRvType(shelter.shelter_type as ShelterType)) {
    if (shelter.owner_user_id) {
      await supabase
        .from("fee_assignments")
        .delete()
        .eq("user_id", shelter.owner_user_id)
        .eq("fee_type", "addon")
        .eq("year", shelter.year);
    }
    if (shelter.rv_amperage) {
      const fees = await calculateMemberFees(newOwnerUserId, shelter.shelter_type, shelter.rv_amperage, null);
      await updateMemberFees(newOwnerUserId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
    }
  }

  identifyFromDb(newOwnerUserId);
  track(newOwnerUserId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId, ownershipTransferred: true });
}

export interface AdminCreateShelterInput {
  shelter_type: ShelterType;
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
}

export async function adminCreateShelterForMember(
  ownerUserId: string,
  data: AdminCreateShelterInput,
): Promise<{ shelterId: string }> {
  const { supabase } = await requireAdminCaller();
  const year = new Date().getFullYear();

  assertValidShelterData({
    shelter_type: data.shelter_type,
    name: data.name ?? "",
    max_occupants: data.max_occupants ?? 1,
    rv_length_ft: data.rv_length_ft ?? null,
    rv_amperage: data.rv_amperage ?? null,
    shelter_length_ft: data.shelter_length_ft ?? null,
    shelter_width_ft: data.shelter_width_ft ?? null,
    shelter_height_ft: data.shelter_height_ft ?? null,
    needs_power: data.needs_power ?? false,
    needs_pumping: data.needs_pumping ?? false,
    shelter_description: data.shelter_description ?? null,
  });

  const { data: existingShelter, error: existingError } = await supabase
    .from("shelters")
    .select("id")
    .eq("owner_user_id", ownerUserId)
    .eq("year", year)
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (existingError) {
    throw new ActionError(existingError.message, "DATABASE");
  }
  if (existingShelter) {
    throw new ConflictError("Member already owns a shelter for this year");
  }

  const result = await supabase
    .from("shelters")
    .insert({
      owner_user_id: ownerUserId,
      name: data.name || null,
      shelter_type: data.shelter_type,
      rv_length_ft: data.rv_length_ft ?? null,
      rv_amperage: data.rv_amperage ?? null,
      shelter_length_ft: data.shelter_length_ft ?? null,
      shelter_width_ft: data.shelter_width_ft ?? null,
      shelter_height_ft: data.shelter_height_ft ?? null,
      needs_power: data.needs_power ?? false,
      needs_pumping: data.needs_pumping ?? false,
      shelter_description: data.shelter_description || null,
      max_occupants: data.max_occupants ?? 1,
      year,
    })
    .select()
    .single();

  if (result.error?.code === "23505") {
    throw new ConflictError("Member already owns a shelter for this year");
  }
  const shelter = unwrap(result, "Shelter");

  unwrapMutation(
    await supabase.from("shelter_assignments").insert({
      shelter_id: shelter.id,
      user_id: ownerUserId,
      is_owner: true,
      status: "confirmed",
    }),
  );

  if (isRvType(data.shelter_type) && data.rv_amperage) {
    const fees = await calculateMemberFees(ownerUserId, data.shelter_type, data.rv_amperage, null);
    await updateMemberFees(ownerUserId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
  }

  identifyFromDb(ownerUserId);
  track(ownerUserId, EVENTS.SHELTER_CREATED, {
    shelterId: shelter.id,
    shelterType: data.shelter_type,
    admin: true,
  });
  return { shelterId: shelter.id };
}

export async function adminSetAssignmentStatus(assignmentId: string, status: ShelterAssignmentStatus): Promise<void> {
  const { supabase } = await requireAdminCaller();
  assertValidAssignmentStatus(status);

  const { data: assignment, error: fetchError } = await supabase
    .from("shelter_assignments")
    .select("id, status, user_id")
    .eq("id", assignmentId)
    .single();

  if (fetchError || !assignment) {
    throw new NotFoundError("Shelter assignment");
  }

  const from = assignment.status as ShelterAssignmentStatus;
  if (from === status) {
    return;
  }

  // Confirmed → anything else is not a transition; use remove instead.
  if (from === "confirmed") {
    throw new ValidationError("Confirmed assignments cannot change status; remove the member instead");
  }

  assertValidAssignmentTransition(from, status);

  const { error } = await supabase.from("shelter_assignments").update({ status }).eq("id", assignmentId);
  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  if (assignment.user_id) {
    identifyFromDb(assignment.user_id);
    track(assignment.user_id, EVENTS.SHELTER_ASSIGNMENT_APPROVED, { assignmentId, status });
  }
}

export async function updateShelterPlacement(shelterId: string, mapX: number, mapY: number): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { error } = await supabase.from("shelters").update({ map_x: mapX, map_y: mapY }).eq("id", shelterId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function clearShelterPlacement(shelterId: string): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { error } = await supabase.from("shelters").update({ map_x: null, map_y: null }).eq("id", shelterId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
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
): Promise<{ feesRecalculated: boolean }> {
  const { supabase } = await requireAdminCaller();

  const { data: shelter } = await supabase
    .from("shelters")
    .select(
      "shelter_type, shelter_length_ft, shelter_width_ft, shelter_height_ft, shelter_description, owner_user_id, rv_amperage, year",
    )
    .eq("id", shelterId)
    .single();

  if (!shelter) {
    throw new NotFoundError("Shelter");
  }

  const shelterType = shelter.shelter_type as ShelterType;
  const validationData = normalizeShelterUpdateForValidation(shelterType, shelter, data);
  assertValidShelterUpdate(shelterType, validationData);

  const updates: ShelterUpdate = {
    name: data.name || null,
    max_occupants: data.max_occupants || 1,
  };

  if (isRvType(shelterType)) {
    updates.rv_length_ft = data.rv_length_ft;
    updates.rv_amperage = data.rv_amperage;
  }

  if (isDimensionedType(shelterType)) {
    updates.shelter_length_ft = data.shelter_length_ft;
    updates.shelter_width_ft = data.shelter_width_ft;
    updates.shelter_height_ft = data.shelter_height_ft;
  }

  if (["car", "truck", "van"].includes(shelterType)) {
    updates.needs_power = data.needs_power ?? false;
    updates.needs_pumping = data.needs_pumping ?? false;
  }

  if (shelterType === "other") {
    updates.shelter_description = data.shelter_description ?? null;
  }

  const { error } = await supabase.from("shelters").update(updates).eq("id", shelterId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  let feesRecalculated = false;
  if (
    isRvType(shelterType) &&
    shelter.owner_user_id &&
    data.rv_amperage !== undefined &&
    data.rv_amperage !== shelter.rv_amperage
  ) {
    if (data.rv_amperage) {
      const fees = await calculateMemberFees(shelter.owner_user_id, shelterType, data.rv_amperage, null);
      await updateMemberFees(shelter.owner_user_id, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
      feesRecalculated = true;
    } else {
      const { error: feeDeleteError } = await supabase
        .from("fee_assignments")
        .delete()
        .eq("user_id", shelter.owner_user_id)
        .eq("fee_type", "addon")
        .eq("year", shelter.year);
      if (feeDeleteError) {
        throw new ActionError(feeDeleteError.message, "DATABASE");
      }
      feesRecalculated = true;
    }
  }

  if (shelter.owner_user_id) {
    identifyFromDb(shelter.owner_user_id);
  }

  return { feesRecalculated };
}

export async function adminDeleteShelter(shelterId: string): Promise<void> {
  const { supabase } = await requireAdminCaller();

  const { data: shelter } = await supabase
    .from("shelters")
    .select("id, owner_user_id, shelter_type, year")
    .eq("id", shelterId)
    .single();

  if (!shelter) {
    throw new NotFoundError("Shelter");
  }

  if (isRvType(shelter.shelter_type as ShelterType) && shelter.owner_user_id) {
    await supabase
      .from("fee_assignments")
      .delete()
      .eq("user_id", shelter.owner_user_id)
      .eq("fee_type", "addon")
      .eq("year", shelter.year);
  }

  const { error } = await supabase.from("shelters").delete().eq("id", shelterId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}
