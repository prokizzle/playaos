import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates, kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq, inArray } from "drizzle-orm";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { importantDateScope, kitchenRowScope, loadKitchenHeadcounts } from "../kitchen-read-scope";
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
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() + hasAdminRole("operations") above admitted the caller, operations delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  await requireEventFeatureInScope("KitchenManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <PageHeader title="Menu Planning" />
        <AdminScopeUnavailable scope={scope} action="/admin/kitchen/menu-planning" feature="menu planning" />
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

  const [dailyNoteRows, eventDateRows, headcountRows] = await Promise.all([
    dbAdmin
      .select()
      .from(kitchenDailyNotes)
      .where(and(eq(kitchenDailyNotes.orgId, orgId), kitchenRowScope(kitchenDailyNotes, scope)))
      .orderBy(asc(kitchenDailyNotes.date)),
    // Event dates for reference: this event's, or the annual year's event-less ones
    dbAdmin
      .select({ date: importantDates.date, title: importantDates.title })
      .from(importantDates)
      .where(
        and(eq(importantDates.orgId, orgId), eq(importantDates.category, "event"), importantDateScope(orgId, scope)),
      )
      .orderBy(asc(importantDates.date)),
    loadKitchenHeadcounts(orgId, scope),
  ]);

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

  const scopeToken = eventScopeToken(scope);

  return (
    <MenuPlanningClient
      key={scopeToken}
      scopeToken={scopeToken}
      menuItems={transformedItems}
      dailyNotes={transformedNotes}
      eventDates={eventDateRows}
      headcounts={transformedHeadcounts}
    />
  );
}
