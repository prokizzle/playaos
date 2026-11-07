import Link from "next/link";
import { redirect } from "next/navigation";

import { getEventKitchenAllergyAlerts } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { kitchenAllergyAlerts, kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, Card, PageHeader, StatCard } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";
import { AlertTriangle, Calendar, ChefHat, Sparkles, Utensils } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { DailyAlerts } from "./daily-alerts";
import { IngredientSummary } from "./ingredient-summary";
import { kitchenRowScope, kitchenScopeLabel, kitchenScopeQuery, loadKitchenHeadcounts } from "./kitchen-read-scope";
import { MenuBuilder } from "./menu-builder";

export const metadata: Metadata = {
  title: "Kitchen Operations | Admin",
  description: "Manage menus, ingredients, and dietary alerts",
};

interface KitchenAllergyAlertRow {
  date: string | null;
  dietaryRestrictions: string[] | null;
  epipenCount: number | null;
  totalWithRestrictions: number | null;
}

/**
 * Dietary alerts for the rendered scope. The event path counts only that event's participants, so a
 * second event in the same year never adds its people to this list.
 */
async function loadAllergyAlerts(orgId: string, scope: RenderableEventScope): Promise<KitchenAllergyAlertRow[]> {
  if (scope.kind === "event") return getEventKitchenAllergyAlerts(orgId, scope.event.id);
  // TODO(playa-0i3qp.11.16): the annual kitchen_allergy_alerts view picks member years with CURRENT_DATE; replace with a year-parameterised query
  const rows = await dbAdmin.select().from(kitchenAllergyAlerts).where(eq(kitchenAllergyAlerts.orgId, orgId));
  return rows
    .filter((row) => row.year !== null && Number(row.year) === scope.year)
    .map((row) => ({
      date: row.date,
      // The legacy view returns a text[] that drizzle-kit pulled as text.
      dietaryRestrictions: row.dietaryRestrictions as string[] | null,
      epipenCount: row.epipenCount,
      totalWithRestrictions: row.totalWithRestrictions,
    }));
}

function KitchenHeader({ briefingHref }: { briefingHref?: string }) {
  return (
    <PageHeader
      title={
        <span className="flex items-center gap-2">
          <ChefHat className="h-6 w-6" />
          Kitchen Operations
        </span>
      }
      subtitle="Plan menus, track ingredients, and monitor dietary needs"
      actions={
        briefingHref ? (
          <Button asChild size="sm" className="gap-2">
            <Link href={briefingHref}>
              <Sparkles className="h-4 w-4" />
              AI Briefing
            </Link>
          </Button>
        ) : undefined
      }
    />
  );
}

export default async function KitchenPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() + hasAdminRole("operations") above admitted the caller, operations delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  await requireEventFeatureInScope("KitchenManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <KitchenHeader />
        <AdminScopeUnavailable scope={scope} action="/admin/kitchen" feature="kitchen operations" />
      </div>
    );
  }

  const menuItemRows = await dbAdmin
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.orgId, orgId), eq(menuItems.isActive, true), kitchenRowScope(menuItems, scope)))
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

  const [dailyNoteRows, allergyAlertRows, headcountRows] = await Promise.all([
    dbAdmin
      .select()
      .from(kitchenDailyNotes)
      .where(and(eq(kitchenDailyNotes.orgId, orgId), kitchenRowScope(kitchenDailyNotes, scope)))
      .orderBy(asc(kitchenDailyNotes.date)),
    loadAllergyAlerts(orgId, scope),
    loadKitchenHeadcounts(orgId, scope),
  ]);

  const scopeToken = eventScopeToken(scope);

  return (
    <div className="space-y-8">
      <KitchenHeader briefingHref={`/admin/kitchen/briefing${kitchenScopeQuery(scope)}`} />

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          icon={Calendar}
          label="Menu Items"
          value={String(menuItemRows.length)}
          sub={`Meals planned for ${kitchenScopeLabel(scope)}`}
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
            year: scope.year,
            dietary_restrictions: a.dietaryRestrictions,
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
        <MenuBuilder key={scopeToken} scopeToken={scopeToken} menuItems={menuItemsWithIngredients} />
      </Card>

      {/* Ingredient Summary Section */}
      <Card title="Ingredient Summary">
        <IngredientSummary
          menuItems={menuItemsWithIngredients}
          headcounts={headcountRows.map((h) => ({
            date_value: h.dateValue,
            // Quantities use the projection, like event_kitchen_ingredient_needs, so attendees with
            // unknown travel dates are still fed. Attendance displays keep totalPresent.
            total_present: h.projectedPresent ?? h.totalPresent,
          }))}
        />
      </Card>
    </div>
  );
}
