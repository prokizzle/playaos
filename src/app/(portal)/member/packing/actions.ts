"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { createClient } from "@/lib/supabase/server";

export type PackingStatus = "review" | "camp_has" | "have" | "need" | "packed";
export type Priority = "must" | "nice" | "optional" | "na";

export async function updateItemStatus(itemId: string, status: PackingStatus, isCustom = false) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const year = new Date().getFullYear();

  if (isCustom) {
    // Update custom item
    const { error } = await supabase
      .from("member_custom_packing_items")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", itemId)
      .eq("user_id", user.id);

    if (error) return { error: error.message };
  } else {
    // Upsert member packing item status
    const { error } = await supabase.from("member_packing_items").upsert(
      {
        user_id: user.id,
        item_id: itemId,
        status,
        year,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "user_id,item_id,year",
      },
    );

    if (error) return { error: error.message };
  }

  invalidate.memberPacking();
  track(user.id, EVENTS.PACKING_ITEM_UPDATED, { itemId, status, isCustom });
  return { success: true };
}

export async function addCustomItem(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const name = formData.get("name") as string;
  const categoryId = formData.get("categoryId") as string;
  const priority = (formData.get("priority") as Priority) || "nice";
  const notes = (formData.get("notes") as string) || null;
  const year = new Date().getFullYear();

  if (!name?.trim()) return { error: "Name is required" };

  const { error } = await supabase.from("member_custom_packing_items").insert({
    user_id: user.id,
    category_id: categoryId,
    name: name.trim(),
    priority,
    status: "need",
    notes,
    year,
  });

  if (error) return { error: error.message };

  invalidate.memberPacking();
  track(user.id, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { categoryId });
  return { success: true };
}

export async function deleteCustomItem(itemId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase.from("member_custom_packing_items").delete().eq("id", itemId).eq("user_id", user.id);

  if (error) return { error: error.message };

  invalidate.memberPacking();
  track(user.id, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId });
  return { success: true };
}
