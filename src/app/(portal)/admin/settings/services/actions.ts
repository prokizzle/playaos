"use server";

import { createClient } from "@/lib/supabase/server";
import { invalidate } from "@/lib/cache/invalidate";

export type CampServiceUpdate = {
  name?: string;
  description?: string | null;
  sort_order?: number;
  is_active?: boolean;
  has_shifts?: boolean;
  has_inventory?: boolean;
  has_planning?: boolean;
  has_tasks?: boolean;
  nav_label?: string | null;
};

function slugFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "") || "service";
}

export async function createCampService(formData: FormData): Promise<{ error?: string; success?: boolean }> {
  const supabase = await createClient();
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { error: "Name is required" };

  const slug = (formData.get("slug") as string)?.trim() || slugFromName(name);
  const description = (formData.get("description") as string)?.trim() || null;
  const sort_order = parseInt((formData.get("sort_order") as string) || "0", 10);
  const nav_label = (formData.get("nav_label") as string)?.trim() || null;
  const has_shifts = formData.get("has_shifts") === "on";
  const has_inventory = formData.get("has_inventory") === "on";
  const has_planning = formData.get("has_planning") === "on";
  const has_tasks = formData.get("has_tasks") === "on";

  const { error } = await (supabase as any).from("camp_services").insert({
    slug,
    name,
    description,
    sort_order,
    nav_label,
    has_shifts,
    has_inventory,
    has_planning,
    has_tasks,
    is_active: true,
  });

  if (error) return { error: error.message };
  invalidate.settingsServices();
  return { success: true };
}

export async function updateCampService(
  id: string,
  updates: CampServiceUpdate,
): Promise<{ error?: string; success?: boolean }> {
  const supabase = await createClient();
  const { error } = await (supabase as any).from("camp_services").update(updates).eq("id", id);
  if (error) return { error: error.message };
  invalidate.settingsServices();
  return { success: true };
}

export async function deleteCampService(id: string): Promise<{ error?: string; success?: boolean }> {
  const supabase = await createClient();
  // Unlink any shift_types, inventory_items, tasks (SET NULL on delete handles this; we just delete)
  const { error } = await (supabase as any).from("camp_services").delete().eq("id", id);
  if (error) return { error: error.message };
  invalidate.settingsServices();
  return { success: true };
}
