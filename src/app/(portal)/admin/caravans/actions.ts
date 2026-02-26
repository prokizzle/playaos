"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function createCaravan(formData: FormData) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    logError("Not authenticated", { action: "createCaravan" });
    return { error: "Not authenticated" };
  }

  const data = {
    name: formData.get("name") as string,
    year: new Date().getFullYear(),
    departure_date: formData.get("departure_date") as string,
    departure_time: (formData.get("departure_time") as string) || null,
    meeting_point: (formData.get("meeting_point") as string) || null,
    notes: (formData.get("notes") as string) || null,
    created_by: user.id,
  };

  const { error } = await supabase.from("caravans").insert(data);

  if (error) {
    logError(error, { action: "createCaravan" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}

export async function updateCaravan(caravanId: string, formData: FormData) {
  const supabase = await createClient();

  const data = {
    name: formData.get("name") as string,
    departure_date: formData.get("departure_date") as string,
    departure_time: (formData.get("departure_time") as string) || null,
    meeting_point: (formData.get("meeting_point") as string) || null,
    notes: (formData.get("notes") as string) || null,
  };

  const { error } = await supabase.from("caravans").update(data).eq("id", caravanId);

  if (error) {
    logError(error, { action: "updateCaravan" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}

export async function deleteCaravan(caravanId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("caravans").update({ is_active: false }).eq("id", caravanId);

  if (error) {
    logError(error, { action: "deleteCaravan" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}

export async function addVehicleToCaravan(caravanId: string, offerId: string) {
  const supabase = await createClient();

  // Get current max position
  const { data: existing } = await supabase
    .from("caravan_vehicles")
    .select("position")
    .eq("caravan_id", caravanId)
    .order("position", { ascending: false })
    .limit(1)
    .single();

  const nextPosition = (existing?.position ?? 0) + 1;

  const { error } = await supabase.from("caravan_vehicles").insert({
    caravan_id: caravanId,
    rideshare_offer_id: offerId,
    position: nextPosition,
  });

  if (error) {
    logError(error, { action: "addVehicleToCaravan" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}

export async function removeVehicleFromCaravan(vehicleId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("caravan_vehicles").delete().eq("id", vehicleId);

  if (error) {
    logError(error, { action: "removeVehicleFromCaravan" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}

export async function reorderVehicle(vehicleId: string, newPosition: number) {
  const supabase = await createClient();

  const { error } = await supabase.from("caravan_vehicles").update({ position: newPosition }).eq("id", vehicleId);

  if (error) {
    logError(error, { action: "reorderVehicle" });
    return { error: error.message };
  }

  invalidate.adminCaravans();
  return { success: true };
}
