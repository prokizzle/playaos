import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import {
  dailyHeadcount,
  kitchenAllergyAlerts,
  kitchenDailyNotes,
  menuIngredients,
  menuItems,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card, PageHeader, StatCard } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";
import { AlertTriangle, Calendar, ChefHat, Sparkles, Utensils } from "lucide-react";
import type { Metadata } from "next";

import { requireEventFeature } from "@/lib/event-features";

import { DailyAlerts } from "./daily-alerts";
import { IngredientSummary } from "./ingredient-summary";
import { MenuBuilder } from "./menu-builder";

export const metadata: Metadata = {
  title: "Kitchen Operations | Admin",
  description: "Manage menus, ingredients, and dietary alerts",
};

export default async function KitchenPage() {
  const { orgId } = await requireAdminContext();
  await requireEventFeature("KitchenManagement", "admin");

  // Get current year
  const currentYear = new Date().getFullYear();

  // Fetch menu items for current year with ingredients
  const menuItemRows = await dbAdmin
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.year, currentYear), eq(menuItems.orgId, orgId), eq(menuItems.isActive, true)))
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
  const dailyNoteRows = await dbAdmin
    .select()
    .from(kitchenDailyNotes)
    .where(and(eq(kitchenDailyNotes.year, currentYear), eq(kitchenDailyNotes.orgId, orgId)))
    .orderBy(asc(kitchenDailyNotes.date));

  // Fetch allergy alerts view (filtered to this org)
  const allergyAlertRows = await dbAdmin
    .select()
    .from(kitchenAllergyAlerts)
    .where(eq(kitchenAllergyAlerts.orgId, orgId));

  // Fetch daily headcount from existing view for context (filtered to this org)
  const headcountRows = await dbAdmin.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId));

  return (
    <div className="space-y-8">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <ChefHat className="h-6 w-6" />
            Kitchen Operations
          </span>
        }
        subtitle="Plan menus, track ingredients, and monitor dietary needs"
        actions={
          <Button asChild size="sm" className="gap-2">
            <Link href="/admin/kitchen/briefing">
              <Sparkles className="h-4 w-4" />
              AI Briefing
            </Link>
          </Button>
        }
      />

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          icon={Calendar}
          label="Menu Items"
          value={String(menuItemRows.length)}
          sub="Meals planned this year"
        />
        <StatCard icon={Utensils} label="Daily Notes" value={String(dailyNoteRows.length)} sub="Prep notes recorded" />
        <StatCard
          icon={AlertTriangle}
          label="Days with Alerts"
          value={String(allergyAlertRows.length)}
          sub="Dietary restrictions flagged"
          variant={allergyAlertRows.length > 0 ? "warning" : "success"}
        />
      </div>

      {/* Allergy Alerts Section */}
      <Card title="Daily Dietary Alerts">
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
      </Card>

      {/* Menu Builder Section */}
      <Card title="Menu Builder" noPadding>
        <MenuBuilder menuItems={menuItemsWithIngredients} />
      </Card>

      {/* Ingredient Summary Section */}
      <Card title="Ingredient Summary">
        <IngredientSummary
          menuItems={menuItemsWithIngredients}
          headcounts={headcountRows.map((h) => ({
            date_value: h.dateValue,
            total_present: h.totalPresent,
          }))}
        />
      </Card>
    </div>
  );
}
