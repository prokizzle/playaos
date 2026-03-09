"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { kitchenDailyNotes, menuIngredients, menuItems } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function createMenuItem(formData: FormData) {
  const { orgId, profileId } = await requireAdminContext();

  const date = formData.get("date") as string;
  const mealType = formData.get("meal_type") as string;
  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const isVegan = formData.get("is_vegan") === "true";
  const isVegetarian = formData.get("is_vegetarian") === "true";
  const isGlutenFree = formData.get("is_gluten_free") === "true";

  try {
    await db.insert(menuItems).values({
      year: new Date().getFullYear(),
      date,
      mealType,
      name,
      description: description || null,
      isVegan,
      isVegetarian,
      isGlutenFree,
      createdBy: profileId,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "createMenuItem" });
    return;
  }

  invalidate.adminKitchen();
  track(profileId, EVENTS.MENU_ITEM_CREATED, { name, mealType, date });
}

export async function updateMenuItem(itemId: string, formData: FormData) {
  const { orgId } = await requireAdminContext();

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const isVegan = formData.get("is_vegan") === "true";
  const isVegetarian = formData.get("is_vegetarian") === "true";
  const isGlutenFree = formData.get("is_gluten_free") === "true";

  try {
    await db
      .update(menuItems)
      .set({
        name,
        description: description || null,
        isVegan,
        isVegetarian,
        isGlutenFree,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "updateMenuItem" });
    return;
  }

  invalidate.adminKitchen();
}

export async function deleteMenuItem(itemId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .update(menuItems)
      .set({ isActive: false })
      .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "deleteMenuItem" });
    return;
  }

  invalidate.adminKitchen();
}

export async function addIngredient(menuItemId: string, formData: FormData) {
  const { orgId } = await requireAdminContext();

  const ingredient = formData.get("ingredient") as string;
  const quantityPerPerson = parseFloat(formData.get("quantity_per_person") as string);
  const unit = formData.get("unit") as string;
  const notes = formData.get("notes") as string;

  try {
    await db.insert(menuIngredients).values({
      menuItemId,
      ingredient,
      quantityPerPerson: Number.isNaN(quantityPerPerson) ? null : String(quantityPerPerson),
      unit: unit || null,
      notes: notes || null,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "addIngredient" });
    return;
  }

  invalidate.adminKitchen();
}

export async function removeIngredient(ingredientId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db.delete(menuIngredients).where(and(eq(menuIngredients.id, ingredientId), eq(menuIngredients.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "removeIngredient" });
    return;
  }

  invalidate.adminKitchen();
}

export async function updateDailyNotes(date: string, formData: FormData) {
  const { orgId, profileId } = await requireAdminContext();

  const notes = formData.get("notes") as string;
  const headcountEstimate = parseInt(formData.get("headcount_estimate") as string, 10);
  const veganCount = parseInt(formData.get("vegan_count") as string, 10);
  const vegetarianCount = parseInt(formData.get("vegetarian_count") as string, 10);
  const glutenFreeCount = parseInt(formData.get("gluten_free_count") as string, 10);

  const year = new Date().getFullYear();

  try {
    await db
      .insert(kitchenDailyNotes)
      .values({
        year,
        date,
        notes: notes || null,
        headcountEstimate: Number.isNaN(headcountEstimate) ? null : headcountEstimate,
        veganCount: Number.isNaN(veganCount) ? null : veganCount,
        vegetarianCount: Number.isNaN(vegetarianCount) ? null : vegetarianCount,
        glutenFreeCount: Number.isNaN(glutenFreeCount) ? null : glutenFreeCount,
        createdBy: profileId,
        updatedAt: new Date().toISOString(),
        orgId,
      })
      .onConflictDoUpdate({
        target: [kitchenDailyNotes.year, kitchenDailyNotes.date],
        set: {
          notes: notes || null,
          headcountEstimate: Number.isNaN(headcountEstimate) ? null : headcountEstimate,
          veganCount: Number.isNaN(veganCount) ? null : veganCount,
          vegetarianCount: Number.isNaN(vegetarianCount) ? null : vegetarianCount,
          glutenFreeCount: Number.isNaN(glutenFreeCount) ? null : glutenFreeCount,
          createdBy: profileId,
          updatedAt: new Date().toISOString(),
        },
      });
  } catch (error) {
    logError(error, { action: "updateDailyNotes" });
    return;
  }

  invalidate.adminKitchen();
}
