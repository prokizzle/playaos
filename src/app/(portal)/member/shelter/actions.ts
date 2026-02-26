"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import {
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { ConflictError, NotFoundError, requireAuth, unwrap, unwrapMutation, withErrorHandling } from "@/lib/errors";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";
import { createClient } from "@/lib/supabase/server";

export async function createShelter(formData: FormData) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const shelterType = formData.get("shelter_type") as string;
      const name = formData.get("name") as string;
      const maxOccupants = parseInt(formData.get("max_occupants") as string, 10) || 1;
      const rvLengthFt = formData.get("rv_length_ft") ? parseInt(formData.get("rv_length_ft") as string, 10) : null;
      const rvAmperage = formData.get("rv_amperage") ? parseInt(formData.get("rv_amperage") as string, 10) : null;
      const shelterLengthFt = formData.get("shelter_length_ft")
        ? parseFloat(formData.get("shelter_length_ft") as string)
        : null;
      const shelterWidthFt = formData.get("shelter_width_ft")
        ? parseFloat(formData.get("shelter_width_ft") as string)
        : null;
      const shelterHeightFt = formData.get("shelter_height_ft")
        ? parseFloat(formData.get("shelter_height_ft") as string)
        : null;
      const needsPower = formData.get("needs_power") === "true";
      const needsPumping = formData.get("needs_pumping") === "true";
      const shelterDescription = formData.get("shelter_description") as string | null;

      // Validate shelter data via DBC contract
      assertValidShelterData({
        shelter_type: shelterType as ShelterType,
        name,
        max_occupants: maxOccupants,
        rv_length_ft: rvLengthFt,
        rv_amperage: rvAmperage,
        shelter_length_ft: shelterLengthFt,
        shelter_width_ft: shelterWidthFt,
        shelter_height_ft: shelterHeightFt,
        needs_power: needsPower,
        needs_pumping: needsPumping,
        shelter_description: shelterDescription,
      });

      const year = new Date().getFullYear();

      // Check if user already owns a shelter this year
      const { data: existingShelter } = await supabase
        .from("shelters")
        .select("id")
        .eq("owner_user_id", user.id)
        .eq("year", year)
        .single();

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      // Create shelter
      const result = await supabase
        .from("shelters")
        .insert({
          owner_user_id: user.id,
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
      const shelter = unwrap(result, "Shelter");

      // Create owner assignment
      const assignmentResult = await supabase.from("shelter_assignments").insert({
        shelter_id: shelter.id,
        user_id: user.id,
        is_owner: true,
        status: "confirmed",
      });
      unwrapMutation(assignmentResult);

      // Recalculate fees if RV/trailer - RV fees are add-ons (not base dues)
      if (isRvType(shelterType as ShelterType) && rvAmperage) {
        const fees = await calculateMemberFees(user.id, shelterType, rvAmperage, null);
        await updateMemberFees(user.id, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
      }

      // Notify admins opted into logistics notifications
      const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: user.id,
        changeType: "Shelter",
        changeDetails: [`Registered a new ${shelterType} shelter: "${name}"`],
      });

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_CREATED, { shelterId: shelter.id, shelterType });
      return { shelterId: shelter.id };
    },
    { action: "createShelter" },
  );
}

export async function joinShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Check shelter capacity
      const { data: shelter } = await supabase
        .from("shelters")
        .select(`
        id,
        max_occupants,
        shelter_assignments(count)
      `)
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new ConflictError("Shelter not found");

      const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
      const maxOccupants = shelter.max_occupants ?? 1;
      if (currentOccupants >= maxOccupants) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if already assigned
      const { data: existing } = await supabase
        .from("shelter_assignments")
        .select("id")
        .eq("shelter_id", shelterId)
        .eq("user_id", user.id)
        .single();

      if (existing) {
        throw new ConflictError("Already assigned to this shelter");
      }

      const { error } = await supabase.from("shelter_assignments").insert({
        shelter_id: shelterId,
        user_id: user.id,
        is_owner: false,
        status: "pending",
      });

      if (error) throw new Error(error.message);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_JOINED, { shelterId });
      return undefined;
    },
    { action: "joinShelter" },
  );
}

export async function leaveShelter(assignmentId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Check assignment belongs to user and isn't owner
      const { data: assignment } = await supabase
        .from("shelter_assignments")
        .select("id, is_owner")
        .eq("id", assignmentId)
        .eq("user_id", user.id)
        .single();

      if (!assignment) throw new ConflictError("Assignment not found");
      if (assignment.is_owner) throw new ConflictError("Owners cannot leave their shelter");

      const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);

      if (error) throw new Error(error.message);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_LEFT, { assignmentId });
      return undefined;
    },
    { action: "leaveShelter" },
  );
}

export async function inviteToShelter(shelterId: string, inviteeUserId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Verify caller owns this shelter
      const { data: shelter } = await supabase
        .from("shelters")
        .select(`
          id,
          owner_user_id,
          max_occupants,
          shelter_assignments(count)
        `)
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new ConflictError("Shelter not found");
      if (shelter.owner_user_id !== user.id) throw new ConflictError("Only the shelter owner can send invitations");

      // Check capacity
      const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
      if (currentOccupants >= (shelter.max_occupants ?? 1)) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if invitee is already assigned or invited
      const { data: existing } = await supabase
        .from("shelter_assignments")
        .select("id, status")
        .eq("shelter_id", shelterId)
        .eq("user_id", inviteeUserId)
        .single();

      if (existing) {
        throw new ConflictError(existing.status === "invited" ? "Already invited" : "Already assigned to this shelter");
      }

      // invited_by not yet in generated types — use raw insert
      const { error } = await (
        supabase.from("shelter_assignments") as unknown as {
          insert: (data: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
        }
      ).insert({
        shelter_id: shelterId,
        user_id: inviteeUserId,
        is_owner: false,
        status: "invited",
        invited_by: user.id,
      });

      if (error) throw new Error(error.message);

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_INVITE_SENT, { shelterId, inviteeUserId });
      return undefined;
    },
    { action: "inviteToShelter" },
  );
}

export async function respondToInvite(assignmentId: string, accept: boolean) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Verify assignment belongs to user and is an invitation
      const { data: assignment } = await supabase
        .from("shelter_assignments")
        .select("id, status, user_id")
        .eq("id", assignmentId)
        .eq("user_id", user.id)
        .single();

      if (!assignment) throw new ConflictError("Invitation not found");
      if ((assignment as Record<string, unknown>).status !== "invited") {
        throw new ConflictError("This is not a pending invitation");
      }

      if (accept) {
        const { error } = await supabase
          .from("shelter_assignments")
          .update({ status: "confirmed" })
          .eq("id", assignmentId);
        if (error) throw new Error(error.message);
      } else {
        // Decline = delete the assignment
        const { error } = await supabase.from("shelter_assignments").delete().eq("id", assignmentId);
        if (error) throw new Error(error.message);
      }

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_INVITE_RESPONDED, { assignmentId, accepted: accept });
      return undefined;
    },
    { action: "respondToInvite" },
  );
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
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Verify user owns this shelter
      const { data: shelter } = await supabase
        .from("shelters")
        .select("id, owner_user_id, shelter_type")
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new ConflictError("Shelter not found");
      if (shelter.owner_user_id !== user.id) throw new ConflictError("You can only edit your own shelter");

      // Validate update data via DBC contract
      assertValidShelterUpdate(shelter.shelter_type as ShelterType, data);

      // Build update object
      const updates: Record<string, unknown> = {
        name: data.name || null,
        max_occupants: data.max_occupants || 1,
      };

      // Only update RV fields if it's an RV/trailer
      if (isRvType(shelter.shelter_type as ShelterType)) {
        updates.rv_length_ft = data.rv_length_ft;
        updates.rv_amperage = data.rv_amperage;

        // Recalculate fees if amperage changed - RV fees are add-ons
        if (data.rv_amperage) {
          const fees = await calculateMemberFees(user.id, "rv", data.rv_amperage, null);
          await updateMemberFees(user.id, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
        }
      }

      // Update dimension fields for dimensioned shelter types
      if (isDimensionedType(shelter.shelter_type as ShelterType)) {
        updates.shelter_length_ft = data.shelter_length_ft;
        updates.shelter_width_ft = data.shelter_width_ft;
        updates.shelter_height_ft = data.shelter_height_ft;
      }

      // Update vehicle-specific fields
      if (["car", "truck", "van"].includes(shelter.shelter_type)) {
        updates.needs_power = data.needs_power ?? false;
        updates.needs_pumping = data.needs_pumping ?? false;
      }

      // "other" type needs description
      if (shelter.shelter_type === "other") {
        updates.shelter_description = data.shelter_description ?? null;
      }

      const { error } = await supabase.from("shelters").update(updates).eq("id", shelterId);

      if (error) throw new Error(error.message);

      // Notify admins opted into logistics notifications
      const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: user.id,
        changeType: "Shelter",
        changeDetails: [`Updated their ${shelter.shelter_type} shelter`],
      });

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_UPDATED, { shelterId });
      return undefined;
    },
    { action: "updateShelter" },
  );
}

export async function deleteShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Verify user owns this shelter
      const { data: shelter } = await supabase
        .from("shelters")
        .select("id, owner_user_id, shelter_type, rv_amperage, name")
        .eq("id", shelterId)
        .single();

      if (!shelter) throw new NotFoundError("Shelter not found");
      if (shelter.owner_user_id !== user.id) throw new ConflictError("You can only delete your own shelter");

      // Clean up RV/trailer addon fee assignment
      if (isRvType(shelter.shelter_type as ShelterType)) {
        const feeDeleteResult = await supabase
          .from("fee_assignments")
          .delete()
          .eq("user_id", user.id)
          .eq("fee_type", "addon")
          .eq("year", new Date().getFullYear());
        unwrapMutation(feeDeleteResult);
      }

      // Delete shelter (assignments cascade)
      const { error } = await supabase.from("shelters").delete().eq("id", shelterId);
      if (error) throw new Error(error.message);

      // Notify admins
      const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: user.id,
        changeType: "Shelter",
        changeDetails: [`Deleted their ${shelter.shelter_type} shelter "${shelter.name || "Unnamed"}"`],
      });

      invalidate.memberShelter();
      track(user.id, EVENTS.SHELTER_DELETED, { shelterId, shelterType: shelter.shelter_type });
      return undefined;
    },
    { action: "deleteShelter" },
  );
}
