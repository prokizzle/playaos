import Link from "next/link";

import { and, asc, eq } from "drizzle-orm";
import { AlertTriangle, Calendar, ChefHat, Sparkles, Utensils } from "lucide-react";
import type { Metadata } from "next";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  dailyHeadcount,
  kitchenAllergyAlerts,
  kitchenDailyNotes,
  menuIngredients,
  menuItems,
} from "@/lib/drizzle/schema/schema";

import { DailyAlerts } from "./daily-alerts";
import { IngredientSummary } from "./ingredient-summary";
import { MenuBuilder } from "./menu-builder";

export const metadata: Metadata = {
  title: "Kitchen Operations | Admin",
  description: "Manage menus, ingredients, and dietary alerts",
};

export default async function KitchenPage() {
  const { orgId } = await requireOrgContext();

  // Get current year
  const currentYear = new Date().getFullYear();

  // Fetch menu items for current year with ingredients
  const menuItemRows = await db
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.year, currentYear), eq(menuItems.orgId, orgId)))
    .orderBy(asc(menuItems.date), asc(menuItems.mealType));

  // Fetch ingredients for all menu items
  const menuItemIds = menuItemRows.map((item) => item.id);
  const ingredientRows =
    menuItemIds.length > 0 ? await db.select().from(menuIngredients).where(eq(menuIngredients.orgId, orgId)) : [];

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

  // Combine menu items with their ingredients, mapping to snake_case for client components
  const menuItemsWithIngredients = menuItemRows.map((item) => ({
    id: item.id,
    date: item.date,
    meal_type: item.mealType,
    name: item.name,
    description: item.description,
    is_vegan: item.isVegan,
    is_vegetarian: item.isVegetarian,
    is_gluten_free: item.isGlutenFree,
    ingredients: (ingredientsByItem[item.id] || []).map((ing) => ({
      id: ing.id,
      ingredient: ing.ingredient,
      quantity_per_person: ing.quantityPerPerson ? Number(ing.quantityPerPerson) : null,
      unit: ing.unit,
      notes: ing.notes,
    })),
  }));

  // Fetch daily notes
  const dailyNoteRows = await db
    .select()
    .from(kitchenDailyNotes)
    .where(and(eq(kitchenDailyNotes.year, currentYear), eq(kitchenDailyNotes.orgId, orgId)))
    .orderBy(asc(kitchenDailyNotes.date));

  // Fetch allergy alerts view (filtered to this org)
  const allergyAlertRows = await db.select().from(kitchenAllergyAlerts).where(eq(kitchenAllergyAlerts.orgId, orgId));

  // Fetch daily headcount from existing view for context (filtered to this org)
  const headcountRows = await db.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId));

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <ChefHat className="h-6 w-6" />
            Kitchen Operations
          </h1>
          <p className="mt-1 text-base-content/60">Plan menus, track ingredients, and monitor dietary needs</p>
        </div>
        <Link href="/admin/kitchen/briefing" className="btn btn-primary btn-sm gap-2">
          <Sparkles className="h-4 w-4" />
          AI Briefing
        </Link>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Menu Items</span>
            </div>
            <p className="font-bold text-2xl">{menuItemRows.length}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Utensils className="h-5 w-5 text-secondary" />
              <span className="text-base-content/60 text-sm">Daily Notes</span>
            </div>
            <p className="font-bold text-2xl">{dailyNoteRows.length}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              <span className="text-base-content/60 text-sm">Days with Alerts</span>
            </div>
            <p className="font-bold text-2xl">{allergyAlertRows.length}</p>
          </div>
        </div>
      </div>

      {/* Allergy Alerts Section */}
      <SectionCard title="Daily Dietary Alerts">
        <DailyAlerts
          alerts={allergyAlertRows.map((a) => ({
            date: a.date,
            year: a.year ? Number(a.year) : null,
            dietary_restrictions: a.dietaryRestrictions as string[] | null,
            epipen_count: a.epipenCount,
            total_with_restrictions: a.totalWithRestrictions,
          }))}
          headcounts={headcountRows.map((h) => ({
            date_value: h.dateValue,
            total_present: h.totalPresent,
            vegans: h.vegans,
            vegetarians: h.vegetarians,
            gluten_free: h.glutenFree,
            dairy_free: h.dairyFree,
            nut_allergies: h.nutAllergies,
          }))}
        />
      </SectionCard>

      {/* Menu Builder Section */}
      <SectionCard title="Menu Builder" noPadding>
        <MenuBuilder menuItems={menuItemsWithIngredients} />
      </SectionCard>

      {/* Ingredient Summary Section */}
      <SectionCard title="Ingredient Summary">
        <IngredientSummary
          menuItems={menuItemsWithIngredients}
          headcounts={headcountRows.map((h) => ({
            date_value: h.dateValue,
            total_present: h.totalPresent,
          }))}
        />
      </SectionCard>
    </div>
  );
}
