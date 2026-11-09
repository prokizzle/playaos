"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { requireUUID } from "@playa-os/portal-data/contracts";
import * as kitchen from "@playa-os/portal-data/kitchen/writers";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventRowScopeOf } from "@/lib/event-row-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The kitchen pages gate on the operations role, as the nav does. Server actions are POST
 * endpoints callable on their own, so each one re-checks it before any read or write.
 */
async function requireKitchenContext() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) throw new ForbiddenError("Operations role required.");
  return { orgId, profileId, role };
}

/**
 * Re-authorize the scope the page rendered (ADR-132). The token is bound by the page, never read
 * from the event cookie, so a tab that switched events since render still writes to the event its
 * form showed.
 */
async function requireKitchenScope(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireKitchenContext();
  // gate: requireKitchenContext() above passed requireAdminContext() and hasAdminRole("operations").
  const scope = await resolveRenderedEventScope(
    delegatedScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, profileId, scope };
}

/**
 * `year` comes from the rendered scope, not the server clock. The date is still checked: a
 * malformed one must not reach a date column, and an annual-path date outside the scope's year
 * would file the row where that year's pages never show it.
 */
function assertScopedDate(date: unknown, scope: RenderableEventScope): string {
  if (typeof date !== "string" || !ISO_DATE.test(date)) {
    throw new ValidationError("A valid date (YYYY-MM-DD) is required");
  }
  if (scope.kind === "annual" && Number(date.slice(0, 4)) !== scope.year) {
    throw new ValidationError(`The date must fall in ${scope.year}`);
  }
  return date;
}

/** The menu item fields the create and edit forms share. Empty text fields are stored as null. */
function menuItemPatch(formData: FormData): kitchen.MenuItemPatch {
  const text = (key: string) => (formData.get(key) as string | null) || null;
  return {
    name: formData.get("name") as string,
    description: text("description"),
    stationAssignment: text("station_assignment"),
    leadAssignment: text("lead_assignment"),
    prepNotes: text("prep_notes"),
    isVegan: formData.get("is_vegan") === "true",
    isVegetarian: formData.get("is_vegetarian") === "true",
    isGlutenFree: formData.get("is_gluten_free") === "true",
  };
}

function optionalInt(formData: FormData, key: string): number | null {
  const n = parseInt(formData.get(key) as string, 10);
  return Number.isNaN(n) ? null : n;
}

export async function createMenuItem(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireKitchenScope(scopeToken);
      const date = assertScopedDate(formData.get("date"), scope);
      const mealType = formData.get("meal_type") as string;
      const patch = menuItemPatch(formData);

      await kitchen.createMenuItem(orgId, eventRowScopeOf(scope), profileId, { ...patch, date, mealType });

      invalidate.adminKitchen();
      track(profileId, EVENTS.MENU_ITEM_CREATED, { name: patch.name, mealType, date });
    },
    { action: "createMenuItem" },
  );
}

export async function updateMenuItem(scopeToken: unknown, itemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);
      requireUUID(itemId, "itemId");
      await kitchen.updateMenuItem(orgId, eventRowScopeOf(scope), itemId, menuItemPatch(formData));
      invalidate.adminKitchen();
    },
    { action: "updateMenuItem" },
  );
}

export async function deleteMenuItem(scopeToken: unknown, itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);
      requireUUID(itemId, "itemId");
      await kitchen.deactivateMenuItem(orgId, eventRowScopeOf(scope), itemId);
      invalidate.adminKitchen();
    },
    { action: "deleteMenuItem" },
  );
}

export async function addIngredient(scopeToken: unknown, menuItemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);
      requireUUID(menuItemId, "menuItemId");
      const quantityPerPerson = parseFloat(formData.get("quantity_per_person") as string);

      await kitchen.addIngredient(orgId, eventRowScopeOf(scope), menuItemId, {
        ingredient: formData.get("ingredient") as string,
        quantityPerPerson: Number.isNaN(quantityPerPerson) ? null : String(quantityPerPerson),
        unit: (formData.get("unit") as string | null) || null,
        notes: (formData.get("notes") as string | null) || null,
      });

      invalidate.adminKitchen();
    },
    { action: "addIngredient" },
  );
}

export async function removeIngredient(scopeToken: unknown, ingredientId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);
      requireUUID(ingredientId, "ingredientId");
      await kitchen.removeIngredient(orgId, eventRowScopeOf(scope), ingredientId);
      invalidate.adminKitchen();
    },
    { action: "removeIngredient" },
  );
}

export async function updateDailyNotes(scopeToken: unknown, date: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireKitchenScope(scopeToken);
      const noteDate = assertScopedDate(date, scope);

      await kitchen.saveDailyNotes(orgId, eventRowScopeOf(scope), profileId, noteDate, {
        notes: (formData.get("notes") as string | null) || null,
        headcountEstimate: optionalInt(formData, "headcount_estimate"),
        veganCount: optionalInt(formData, "vegan_count"),
        vegetarianCount: optionalInt(formData, "vegetarian_count"),
        glutenFreeCount: optionalInt(formData, "gluten_free_count"),
      });

      invalidate.adminKitchen();
    },
    { action: "updateDailyNotes" },
  );
}
