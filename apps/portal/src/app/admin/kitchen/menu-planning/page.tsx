import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, importantDates, kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { requireEventFeature } from "@/lib/event-features";

import { MenuPlanningClient } from "./menu-planning-client";

interface MenuItemInput {
  id: string;
  date: string;
  meal_type: string;
  name: string;
  description: string | null;
  is_vegan: boolean | null;
  is_vegetarian: boolean | null;
  is_gluten_free: boolean | null;
  prep_notes: string | null;
  station_assignment: string | null;
  lead_assignment: string | null;
  year: number;
  ingredients: {
    id: string;
    ingredient: string;
    quantity_per_person: number | null;
    unit: string | null;
    notes: string | null;
  }[];
}

interface DailyNoteInput {
  date: string;
  notes: string | null;
  headcount_estimate: number | null;
}

export default async function MenuPlanningPage() {
  const { orgId } = await requireAdminContext();
  await requireEventFeature("KitchenManagement", "admin");
  const year = new Date().getFullYear();

  // Fetch all menu items
  const menuItemRows = await dbAdmin
    .select()
    .from(menuItems)
    .where(
      and(
        isNull(menuItems.eventId),
        eq(menuItems.year, year),
        eq(menuItems.orgId, orgId),
        eq(menuItems.isActive, true),
      ),
    )
    .orderBy(asc(menuItems.date), asc(menuItems.mealType));

  // Fetch ingredients for all menu items
  const menuItemIds = menuItemRows.map((item) => item.id);
  const ingredientRows =
    menuItemIds.length > 0
      ? await dbAdmin
          .select()
          .from(menuIngredients)
          .where(and(eq(menuIngredients.orgId, orgId), inArray(menuIngredients.menuItemId, menuItemIds)))
      : [];

  // Group ingredients by menu item
  const ingredientsByItem = ingredientRows.reduce<Record<string, typeof ingredientRows>>((acc, ing) => {
    const existing = acc[ing.menuItemId];
    if (existing) {
      existing.push(ing);
    } else {
      acc[ing.menuItemId] = [ing];
    }
    return acc;
  }, {});

  // Fetch daily notes
  const dailyNoteRows = await dbAdmin
    .select()
    .from(kitchenDailyNotes)
    .where(and(isNull(kitchenDailyNotes.eventId), eq(kitchenDailyNotes.year, year), eq(kitchenDailyNotes.orgId, orgId)))
    .orderBy(asc(kitchenDailyNotes.date));

  // Fetch event dates for reference
  const eventDateRows = await dbAdmin
    .select({ date: importantDates.date, title: importantDates.title })
    .from(importantDates)
    .where(and(eq(importantDates.year, year), eq(importantDates.category, "event"), eq(importantDates.orgId, orgId)))
    .orderBy(asc(importantDates.date));

  // Get headcounts for each day
  const headcountRows = await dbAdmin
    .select({ dateValue: dailyHeadcount.dateValue, totalPresent: dailyHeadcount.totalPresent })
    .from(dailyHeadcount)
    .where(eq(dailyHeadcount.orgId, orgId));

  // Transform data
  const transformedItems: MenuItemInput[] = menuItemRows.map((item) => ({
    id: item.id,
    date: item.date,
    meal_type: item.mealType,
    name: item.name,
    description: item.description ?? null,
    is_vegan: item.isVegan ?? null,
    is_vegetarian: item.isVegetarian ?? null,
    is_gluten_free: item.isGlutenFree ?? null,
    prep_notes: item.prepNotes ?? null,
    station_assignment: item.stationAssignment ?? null,
    lead_assignment: item.leadAssignment ?? null,
    year,
    ingredients: (ingredientsByItem[item.id] || []).map((ing) => ({
      id: ing.id,
      ingredient: ing.ingredient,
      quantity_per_person: ing.quantityPerPerson ? Number(ing.quantityPerPerson) : null,
      unit: ing.unit,
      notes: ing.notes,
    })),
  }));

  const transformedNotes: Record<string, DailyNoteInput> = {};
  for (const note of dailyNoteRows) {
    transformedNotes[note.date] = {
      date: note.date,
      notes: note.notes,
      headcount_estimate: note.headcountEstimate,
    };
  }

  const transformedHeadcounts: Record<string, number> = {};
  for (const hc of headcountRows) {
    if (hc.dateValue) {
      transformedHeadcounts[hc.dateValue] = hc.totalPresent ?? 0;
    }
  }

  return (
    <MenuPlanningClient
      menuItems={transformedItems}
      dailyNotes={transformedNotes}
      eventDates={eventDateRows}
      headcounts={transformedHeadcounts}
      year={year}
    />
  );
}
