"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function createMenuItem(formData: FormData) {
  const supabase = await createClient();

  const { data: profile } = await supabase.auth.getUser();
  if (!profile.user) {
    logError("Not authenticated", { action: "createMenuItem" });
    return;
  }

  const date = formData.get("date") as string;
  const mealType = formData.get("meal_type") as string;
  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const isVegan = formData.get("is_vegan") === "true";
  const isVegetarian = formData.get("is_vegetarian") === "true";
  const isGlutenFree = formData.get("is_gluten_free") === "true";

  const { error } = await supabase.from("menu_items").insert({
    year: new Date().getFullYear(),
    date,
    meal_type: mealType,
    name,
    description: description || null,
    is_vegan: isVegan,
    is_vegetarian: isVegetarian,
    is_gluten_free: isGlutenFree,
    created_by: profile.user.id,
  });

  if (error) {
    logError(error, { action: "createMenuItem" });
    return;
  }

  invalidate.adminKitchen();
  track(profile.user.id, EVENTS.MENU_ITEM_CREATED, { name, mealType, date });
}

export async function updateMenuItem(itemId: string, formData: FormData) {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const isVegan = formData.get("is_vegan") === "true";
  const isVegetarian = formData.get("is_vegetarian") === "true";
  const isGlutenFree = formData.get("is_gluten_free") === "true";

  const { error } = await supabase
    .from("menu_items")
    .update({
      name,
      description: description || null,
      is_vegan: isVegan,
      is_vegetarian: isVegetarian,
      is_gluten_free: isGlutenFree,
      updated_at: new Date().toISOString(),
    })
    .eq("id", itemId);

  if (error) {
    logError(error, { action: "updateMenuItem" });
    return;
  }

  invalidate.adminKitchen();
}

export async function deleteMenuItem(itemId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("menu_items").update({ is_active: false }).eq("id", itemId);

  if (error) {
    logError(error, { action: "deleteMenuItem" });
    return;
  }

  invalidate.adminKitchen();
}

export async function addIngredient(menuItemId: string, formData: FormData) {
  const supabase = await createClient();

  const ingredient = formData.get("ingredient") as string;
  const quantityPerPerson = parseFloat(formData.get("quantity_per_person") as string);
  const unit = formData.get("unit") as string;
  const notes = formData.get("notes") as string;

  const { error } = await supabase.from("menu_ingredients").insert({
    menu_item_id: menuItemId,
    ingredient,
    quantity_per_person: Number.isNaN(quantityPerPerson) ? null : quantityPerPerson,
    unit: unit || null,
    notes: notes || null,
  });

  if (error) {
    logError(error, { action: "addIngredient" });
    return;
  }

  invalidate.adminKitchen();
}

export async function removeIngredient(ingredientId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("menu_ingredients").delete().eq("id", ingredientId);

  if (error) {
    logError(error, { action: "removeIngredient" });
    return;
  }

  invalidate.adminKitchen();
}

export async function updateDailyNotes(date: string, formData: FormData) {
  const supabase = await createClient();

  const { data: profile } = await supabase.auth.getUser();
  if (!profile.user) {
    logError("Not authenticated", { action: "updateDailyNotes" });
    return;
  }

  const notes = formData.get("notes") as string;
  const headcountEstimate = parseInt(formData.get("headcount_estimate") as string, 10);
  const veganCount = parseInt(formData.get("vegan_count") as string, 10);
  const vegetarianCount = parseInt(formData.get("vegetarian_count") as string, 10);
  const glutenFreeCount = parseInt(formData.get("gluten_free_count") as string, 10);

  const year = new Date().getFullYear();

  // Upsert daily notes
  const { error } = await supabase.from("kitchen_daily_notes").upsert(
    {
      year,
      date,
      notes: notes || null,
      headcount_estimate: Number.isNaN(headcountEstimate) ? null : headcountEstimate,
      vegan_count: Number.isNaN(veganCount) ? null : veganCount,
      vegetarian_count: Number.isNaN(vegetarianCount) ? null : vegetarianCount,
      gluten_free_count: Number.isNaN(glutenFreeCount) ? null : glutenFreeCount,
      created_by: profile.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "year,date" },
  );

  if (error) {
    logError(error, { action: "updateDailyNotes" });
    return;
  }

  invalidate.adminKitchen();
}
