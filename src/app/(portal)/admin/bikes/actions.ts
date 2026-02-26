"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function checkoutBike(rentalId: string, bikeInventoryId: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    logError("Not authenticated", { action: "checkoutBike" });
    return { error: "Not authenticated" };
  }

  // Get the rental
  const { data: rental } = await supabase.from("bike_rentals").select("member_id").eq("id", rentalId).single();

  if (!rental) {
    logError("Rental not found", { action: "checkoutBike" });
    return { error: "Rental not found" };
  }

  // Update the bike inventory to mark as rented
  const { error: inventoryError } = await supabase
    .from("bike_inventory")
    .update({
      status: "rented",
      current_renter_id: rental.member_id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bikeInventoryId);

  if (inventoryError) {
    logError(inventoryError, { action: "checkoutBike.updateInventory" });
    return { error: inventoryError.message };
  }

  // Update the rental record
  const { error: rentalError } = await supabase
    .from("bike_rentals")
    .update({
      bike_id: bikeInventoryId,
      status: "checked_out",
      checked_out_at: new Date().toISOString(),
      checked_out_by: user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentalId);

  if (rentalError) {
    logError(rentalError, { action: "checkoutBike.updateRental" });
    return { error: rentalError.message };
  }

  invalidate.adminBikes();
  track(user.id, EVENTS.BIKE_CHECKED_OUT, { rentalId, bikeInventoryId });
  return { success: true };
}

export async function returnBike(rentalId: string, depositStatus: "refunded" | "forfeited", damageNotes?: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    logError("Not authenticated", { action: "returnBike" });
    return { error: "Not authenticated" };
  }

  // Get the rental with bike info
  const { data: rental } = await supabase.from("bike_rentals").select("bike_id").eq("id", rentalId).single();

  if (!rental?.bike_id) {
    logError("Rental or bike not found", { action: "returnBike" });
    return { error: "Rental or bike not found" };
  }

  // Update the bike inventory to mark as available
  const { error: inventoryError } = await supabase
    .from("bike_inventory")
    .update({
      status: "available",
      current_renter_id: null,
      notes: damageNotes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rental.bike_id);

  if (inventoryError) {
    logError(inventoryError, { action: "returnBike.updateInventory" });
    return { error: inventoryError.message };
  }

  // Update the rental record
  const { error: rentalError } = await supabase
    .from("bike_rentals")
    .update({
      status: "returned",
      returned_at: new Date().toISOString(),
      returned_to: user.id,
      deposit_status: depositStatus,
      damage_notes: damageNotes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentalId);

  if (rentalError) {
    logError(rentalError, { action: "returnBike.updateRental" });
    return { error: rentalError.message };
  }

  invalidate.adminBikes();
  track(user.id, EVENTS.BIKE_RETURNED, { rentalId, depositStatus });
  return { success: true };
}

export async function addBikeToInventory(formData: FormData) {
  const supabase = await createClient();

  const data = {
    bike_id: formData.get("bike_id") as string,
    type_id: formData.get("type_id") as string,
    notes: (formData.get("notes") as string) || null,
  };

  const { error } = await supabase.from("bike_inventory").insert(data);

  if (error) {
    logError(error, { action: "addBikeToInventory" });
    return { error: error.message };
  }

  invalidate.adminBikes();
  return { success: true };
}

export async function updateBikeStatus(bikeId: string, status: string, notes?: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from("bike_inventory")
    .update({
      status,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bikeId);

  if (error) {
    logError(error, { action: "updateBikeStatus" });
    return { error: error.message };
  }

  invalidate.adminBikes();
  return { success: true };
}
