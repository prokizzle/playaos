"use server";

import { invalidate } from "@/lib/cache";
import { createServiceClient } from "@/lib/supabase/server";

export async function createCategory(formData: FormData) {
  const supabase = await createServiceClient();

  const name = formData.get("name") as string;
  const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

  const { error } = await supabase.from("packing_list_categories").insert({
    name,
    sort_order: sortOrder,
  });

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}

export async function updateCategory(formData: FormData) {
  const supabase = await createServiceClient();

  const id = formData.get("id") as string;
  const name = formData.get("name") as string;
  const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

  const { error } = await supabase.from("packing_list_categories").update({ name, sort_order: sortOrder }).eq("id", id);

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}

export async function deleteCategory(categoryId: string) {
  const supabase = await createServiceClient();

  const { error } = await supabase.from("packing_list_categories").delete().eq("id", categoryId);

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}

export async function createItem(formData: FormData) {
  const supabase = await createServiceClient();

  const categoryId = formData.get("categoryId") as string;
  const name = formData.get("name") as string;
  const priority = formData.get("priority") as string;
  const notes = (formData.get("notes") as string) || null;
  const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

  const { error } = await supabase.from("packing_list_items").insert({
    category_id: categoryId,
    name,
    priority,
    notes,
    sort_order: sortOrder,
  });

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}

export async function updateItem(formData: FormData) {
  const supabase = await createServiceClient();

  const id = formData.get("id") as string;
  const categoryId = formData.get("categoryId") as string;
  const name = formData.get("name") as string;
  const priority = formData.get("priority") as string;
  const notes = (formData.get("notes") as string) || null;
  const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

  const { error } = await supabase
    .from("packing_list_items")
    .update({
      category_id: categoryId,
      name,
      priority,
      notes,
      sort_order: sortOrder,
    })
    .eq("id", id);

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}

export async function deleteItem(itemId: string) {
  const supabase = await createServiceClient();

  const { error } = await supabase.from("packing_list_items").delete().eq("id", itemId);

  if (error) return { error: error.message };

  invalidate.adminPackingList();
  return { success: true };
}
