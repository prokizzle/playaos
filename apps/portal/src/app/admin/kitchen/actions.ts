"use server";

import { dbAdmin } from "@playa-os/db/client";
import { kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull } from "drizzle-orm";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * CLAUDE.md: derive `year` from the data, not `new Date().getFullYear()` — the server clock is not
 * the data year, so a record dated in the next year gets filed under the current one. Validating
 * the shape first keeps a malformed `date` from reaching an integer column as NaN.
 */
function yearFromDate(date: string): number {
  if (!ISO_DATE.test(date)) {
    throw new ValidationError("A valid date (YYYY-MM-DD) is required");
  }
  return Number(date.slice(0, 4));
}

export async function createMenuItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      const date = formData.get("date") as string;
      const mealType = formData.get("meal_type") as string;
      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const stationAssignment = formData.get("station_assignment") as string;
      const leadAssignment = formData.get("lead_assignment") as string;
      const prepNotes = formData.get("prep_notes") as string;
      const isVegan = formData.get("is_vegan") === "true";
      const isVegetarian = formData.get("is_vegetarian") === "true";
      const isGlutenFree = formData.get("is_gluten_free") === "true";
      const year = yearFromDate(date);

      await dbAdmin.insert(menuItems).values({
        year,
        date,
        mealType,
        name,
        description: description || null,
        stationAssignment: stationAssignment || null,
        leadAssignment: leadAssignment || null,
        prepNotes: prepNotes || null,
        isVegan,
        isVegetarian,
        isGlutenFree,
        createdBy: profileId,
        orgId,
      });

      invalidate.adminKitchen();
      track(profileId, EVENTS.MENU_ITEM_CREATED, { name, mealType, date });
    },
    { action: "createMenuItem" },
  );
}

export async function updateMenuItem(itemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const stationAssignment = formData.get("station_assignment") as string;
      const leadAssignment = formData.get("lead_assignment") as string;
      const prepNotes = formData.get("prep_notes") as string;
      const isVegan = formData.get("is_vegan") === "true";
      const isVegetarian = formData.get("is_vegetarian") === "true";
      const isGlutenFree = formData.get("is_gluten_free") === "true";

      await dbAdmin
        .update(menuItems)
        .set({
          name,
          description: description || null,
          stationAssignment: stationAssignment || null,
          leadAssignment: leadAssignment || null,
          prepNotes: prepNotes || null,
          isVegan,
          isVegetarian,
          isGlutenFree,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId)));

      invalidate.adminKitchen();
    },
    { action: "updateMenuItem" },
  );
}

export async function deleteMenuItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(menuItems)
        .set({ isActive: false })
        .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId)));

      invalidate.adminKitchen();
    },
    { action: "deleteMenuItem" },
  );
}

export async function addIngredient(menuItemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const ingredient = formData.get("ingredient") as string;
      const quantityPerPerson = parseFloat(formData.get("quantity_per_person") as string);
      const unit = formData.get("unit") as string;
      const notes = formData.get("notes") as string;

      await dbAdmin.insert(menuIngredients).values({
        menuItemId,
        ingredient,
        quantityPerPerson: Number.isNaN(quantityPerPerson) ? null : String(quantityPerPerson),
        unit: unit || null,
        notes: notes || null,
        orgId,
      });

      invalidate.adminKitchen();
    },
    { action: "addIngredient" },
  );
}

export async function removeIngredient(ingredientId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .delete(menuIngredients)
        .where(and(eq(menuIngredients.id, ingredientId), eq(menuIngredients.orgId, orgId)));

      invalidate.adminKitchen();
    },
    { action: "removeIngredient" },
  );
}

export async function updateDailyNotes(date: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      const notes = formData.get("notes") as string;
      const headcountEstimate = parseInt(formData.get("headcount_estimate") as string, 10);
      const veganCount = parseInt(formData.get("vegan_count") as string, 10);
      const vegetarianCount = parseInt(formData.get("vegetarian_count") as string, 10);
      const glutenFreeCount = parseInt(formData.get("gluten_free_count") as string, 10);

      const year = yearFromDate(date);

      const existing = await dbAdmin.query.kitchenDailyNotes.findFirst({
        where: and(
          eq(kitchenDailyNotes.orgId, orgId),
          eq(kitchenDailyNotes.year, year),
          eq(kitchenDailyNotes.date, date),
          isNull(kitchenDailyNotes.eventId),
        ),
        columns: { id: true },
      });

      const values = {
        notes: notes || null,
        headcountEstimate: Number.isNaN(headcountEstimate) ? null : headcountEstimate,
        veganCount: Number.isNaN(veganCount) ? null : veganCount,
        vegetarianCount: Number.isNaN(vegetarianCount) ? null : vegetarianCount,
        glutenFreeCount: Number.isNaN(glutenFreeCount) ? null : glutenFreeCount,
        createdBy: profileId,
        updatedAt: new Date().toISOString(),
      };

      if (existing) {
        await dbAdmin
          .update(kitchenDailyNotes)
          .set(values)
          .where(
            and(
              eq(kitchenDailyNotes.year, year),
              eq(kitchenDailyNotes.date, date),
              eq(kitchenDailyNotes.orgId, orgId),
              isNull(kitchenDailyNotes.eventId),
            ),
          );
      } else {
        await dbAdmin.insert(kitchenDailyNotes).values({
          year,
          date,
          orgId,
          ...values,
        });
      }

      invalidate.adminKitchen();
    },
    { action: "updateDailyNotes" },
  );
}
