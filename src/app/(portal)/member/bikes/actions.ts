"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function reserveBike(userId: string, bikeTypeId: string) {
  const supabase = await createClient();

  // Get bike type details for deposit amount
  const { data: bikeType } = await supabase.from("bike_types").select("deposit_amount").eq("id", bikeTypeId).single();

  if (!bikeType) {
    logError("Bike type not found", { action: "reserveBike" });
    return { error: "Bike type not found" };
  }

  // Check if user already has an active rental
  const { data: existingRental } = await supabase
    .from("bike_rentals")
    .select("id")
    .eq("member_id", userId)
    .eq("year", new Date().getFullYear())
    .not("status", "in", '("returned","cancelled")')
    .single();

  if (existingRental) {
    logError("User already has an active rental", { action: "reserveBike" });
    return { error: "You already have an active bike reservation" };
  }

  // Check if user has signed the bike waiver
  const { data: waiverDoc } = await supabase
    .from("documents")
    .select("id")
    .eq("type", "bike_waiver")
    .eq("is_active", true)
    .single();

  let waiverSigned = false;
  let waiverDocId = null;

  if (waiverDoc) {
    const { data: signature } = await supabase
      .from("document_signatures")
      .select("id")
      .eq("document_id", waiverDoc.id)
      .eq("user_id", userId)
      .single();

    waiverSigned = !!signature;
    waiverDocId = waiverDoc.id;
  }

  // Create the rental record
  const rentalData = {
    member_id: userId,
    type_id: bikeTypeId,
    year: new Date().getFullYear(),
    status: waiverSigned ? "pending_payment" : "pending_waiver",
    deposit_amount: bikeType.deposit_amount,
    waiver_signed_at: waiverSigned ? new Date().toISOString() : null,
    waiver_document_id: waiverSigned ? waiverDocId : null,
  };

  const { error } = await supabase.from("bike_rentals").insert(rentalData);

  if (error) {
    logError(error, { action: "reserveBike" });
    return { error: error.message };
  }

  invalidate.memberBikes();
  track(userId, EVENTS.BIKE_RESERVED, { bikeTypeId });
  return { success: true };
}

export async function cancelBikeRental(rentalId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("bike_rentals").update({ status: "cancelled" }).eq("id", rentalId);

  if (error) {
    logError(error, { action: "cancelBikeRental" });
    return { error: error.message };
  }

  invalidate.memberBikes();
  return { success: true };
}
