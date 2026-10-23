import { logError } from "@/lib/errors/logger";
import { createCampListShelterListing } from "@/lib/camp-list/client";
import { createClient } from "@/lib/supabase/server";
import type { TablesInsert, TablesUpdate } from "@/types/database";

import type { WizardRvShelterInput, WizardShelterInput } from "./member-shelters";

type ShelterInsert = TablesInsert<"shelters">;
type ShelterUpdate = TablesUpdate<"shelters">;
const shelterWizardDonePayload = (userId: string, year: number) => ({
  user_id: userId,
  year,
  shelter_wizard_done: true,
});

export async function createWizardShelterLegacy(userId: string, data: WizardShelterInput, currentYear: number) {
  const supabase = await createClient();

  // Insert shelter directly — wizard doesn't collect dimension fields (optional in DB)
  const { data: shelter, error: shelterError } = await supabase
    .from("shelters")
    .insert({
      name: data.name,
      shelter_type: data.shelter_type,
      max_occupants: data.max_occupants,
      year: currentYear,
      owner_user_id: userId,
    })
    .select("id")
    .single();
  if (shelterError) throw shelterError;

  // Create owner assignment
  const { error: assignmentError } = await supabase.from("shelter_assignments").insert({
    shelter_id: shelter.id,
    user_id: userId,
    is_owner: true,
    status: "confirmed",
  });
  if (assignmentError) throw assignmentError;

  // Set wizard done FIRST (shelter creation was successful)
  const wizardPayload = shelterWizardDonePayload(userId, currentYear);
  const { error: wizardError } = await supabase.from("member_camp_years").upsert(wizardPayload, {
    onConflict: "user_id,year",
  });
  if (wizardError) throw wizardError;

  // Camp List listing is best-effort — failure does not block wizard completion
  let shareUrl: string | null = null;
  if (data.hasSpaceForOthers) {
    try {
      const listing = await createCampListShelterListing({
        shelterType: data.shelter_type,
        shelterName: data.name,
        maxOccupants: data.max_occupants,
        userId: userId,
      });
      shareUrl = listing.shareUrl;
    } catch (err) {
      logError(err, {
        action: "createShelterAndMarkWizardDone",
        extra: { step: "camp_list_listing", shelterId: shelter.id },
      });
    }
  }

  return { shareUrl };
}

export async function createWizardRvShelterLegacy(userId: string, data: WizardRvShelterInput, currentYear: number) {
  const supabase = await createClient();
  const shelterPayload: ShelterInsert = {
    name: data.name,
    shelter_type: "rv",
    rv_length_ft: data.rv_length_ft,
    rv_amperage: data.rv_amperage,
    max_occupants: data.max_occupants,
    year: currentYear,
    owner_user_id: userId,
  };

  // Insert shelter directly.
  const { data: shelter, error: shelterError } = await supabase
    .from("shelters")
    .insert(shelterPayload)
    .select("id")
    .single();
  if (shelterError) throw shelterError;

  // Create owner assignment
  const { error: assignmentError } = await supabase.from("shelter_assignments").insert({
    shelter_id: shelter.id,
    user_id: userId,
    is_owner: true,
    status: "confirmed",
  });
  if (assignmentError) throw assignmentError;

  // Set RV dues payer if different from current user
  if (data.rv_dues_payer_user_id !== null && data.rv_dues_payer_user_id !== userId) {
    const payerPayload: ShelterUpdate = { rv_dues_payer_user_id: data.rv_dues_payer_user_id };
    const { error: payerError } = await supabase.from("shelters").update(payerPayload).eq("id", shelter.id);
    if (payerError) throw payerError;

    const { error: payerAssignmentError } = await supabase.from("shelter_assignments").insert({
      shelter_id: shelter.id,
      user_id: data.rv_dues_payer_user_id,
      is_owner: false,
      status: "invited",
      invited_by: userId,
    });
    if (payerAssignmentError) throw payerAssignmentError;
  }

  // Add mates (skip duplicates of payer and current user, who already has an owner assignment)
  const payerId = data.rv_dues_payer_user_id;
  for (const mateId of data.mate_user_ids) {
    if (mateId === userId) continue; // already inserted as owner
    if (payerId !== null && payerId !== userId && mateId === payerId) continue;

    const { error: mateAssignmentError } = await supabase.from("shelter_assignments").insert({
      shelter_id: shelter.id,
      user_id: mateId,
      is_owner: false,
      status: "invited",
      invited_by: userId,
    });
    if (mateAssignmentError) throw mateAssignmentError;
    // Note: mate's shelter_wizard_done is NOT set here — it should be set
    // when they accept the invitation, not when they're invited.
  }

  // Mark shelter wizard done for current user FIRST (shelter creation was successful)
  const wizardPayload = shelterWizardDonePayload(userId, currentYear);
  const { error: wizardError } = await supabase.from("member_camp_years").upsert(wizardPayload, {
    onConflict: "user_id,year",
  });
  if (wizardError) throw wizardError;

  // Camp List listing is best-effort — failure does not block wizard completion
  let shareUrl: string | null = null;
  if (data.hasSpaceForOthers) {
    try {
      const listing = await createCampListShelterListing({
        shelterType: "rv",
        shelterName: data.name,
        maxOccupants: data.max_occupants,
        askingPrice: data.askingPrice ?? null,
        userId: userId,
      });
      shareUrl = listing.shareUrl;
    } catch (err) {
      logError(err, {
        action: "createRvShelterAndMarkWizardDone",
        extra: { step: "camp_list_listing", shelterId: shelter.id },
      });
    }
  }

  return { shareUrl, shelterId: shelter.id };
}
