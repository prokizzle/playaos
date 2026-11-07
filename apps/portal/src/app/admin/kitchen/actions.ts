"use server";

import { dbAdmin } from "@playa-os/db/client";
import { kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { kitchenRowScope as rowInScope } from "./kitchen-read-scope";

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

const scopeEventId = (scope: RenderableEventScope): string | null => (scope.kind === "event" ? scope.event.id : null);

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

export async function createMenuItem(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireKitchenScope(scopeToken);

      const date = assertScopedDate(formData.get("date"), scope);
      const mealType = formData.get("meal_type") as string;
      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const stationAssignment = formData.get("station_assignment") as string;
      const leadAssignment = formData.get("lead_assignment") as string;
      const prepNotes = formData.get("prep_notes") as string;
      const isVegan = formData.get("is_vegan") === "true";
      const isVegetarian = formData.get("is_vegetarian") === "true";
      const isGlutenFree = formData.get("is_gluten_free") === "true";

      await dbAdmin.insert(menuItems).values({
        year: scope.year,
        eventId: scopeEventId(scope),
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

export async function updateMenuItem(scopeToken: unknown, itemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const stationAssignment = formData.get("station_assignment") as string;
      const leadAssignment = formData.get("lead_assignment") as string;
      const prepNotes = formData.get("prep_notes") as string;
      const isVegan = formData.get("is_vegan") === "true";
      const isVegetarian = formData.get("is_vegetarian") === "true";
      const isGlutenFree = formData.get("is_gluten_free") === "true";

      const updated = await dbAdmin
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
        .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId), rowInScope(menuItems, scope)))
        .returning({ id: menuItems.id });
      if (updated.length === 0) throw new NotFoundError("Menu item", itemId);

      invalidate.adminKitchen();
    },
    { action: "updateMenuItem" },
  );
}

export async function deleteMenuItem(scopeToken: unknown, itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);

      const deleted = await dbAdmin
        .update(menuItems)
        .set({ isActive: false })
        .where(and(eq(menuItems.id, itemId), eq(menuItems.orgId, orgId), rowInScope(menuItems, scope)))
        .returning({ id: menuItems.id });
      if (deleted.length === 0) throw new NotFoundError("Menu item", itemId);

      invalidate.adminKitchen();
    },
    { action: "deleteMenuItem" },
  );
}

export async function addIngredient(scopeToken: unknown, menuItemId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);

      // The same-event foreign key is MATCH SIMPLE: a null event_id skips it, so the parent's scope
      // is checked here and its event copied, rather than trusted to the constraint.
      const parent = await dbAdmin.query.menuItems.findFirst({
        where: and(eq(menuItems.id, menuItemId), eq(menuItems.orgId, orgId), rowInScope(menuItems, scope)),
        columns: { id: true, eventId: true },
      });
      if (!parent) throw new NotFoundError("Menu item", menuItemId);

      const ingredient = formData.get("ingredient") as string;
      const quantityPerPerson = parseFloat(formData.get("quantity_per_person") as string);
      const unit = formData.get("unit") as string;
      const notes = formData.get("notes") as string;

      await dbAdmin.insert(menuIngredients).values({
        menuItemId: parent.id,
        eventId: parent.eventId,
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

export async function removeIngredient(scopeToken: unknown, ingredientId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireKitchenScope(scopeToken);

      // An ingredient is in scope when its menu item is.
      const [owned] = await dbAdmin
        .select({ id: menuIngredients.id })
        .from(menuIngredients)
        .innerJoin(menuItems, and(eq(menuItems.id, menuIngredients.menuItemId), eq(menuItems.orgId, orgId)))
        .where(
          and(eq(menuIngredients.id, ingredientId), eq(menuIngredients.orgId, orgId), rowInScope(menuItems, scope)),
        )
        .limit(1);
      if (!owned) throw new NotFoundError("Ingredient", ingredientId);

      await dbAdmin
        .delete(menuIngredients)
        .where(and(eq(menuIngredients.id, owned.id), eq(menuIngredients.orgId, orgId)));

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

      const notes = formData.get("notes") as string;
      const headcountEstimate = parseInt(formData.get("headcount_estimate") as string, 10);
      const veganCount = parseInt(formData.get("vegan_count") as string, 10);
      const vegetarianCount = parseInt(formData.get("vegetarian_count") as string, 10);
      const glutenFreeCount = parseInt(formData.get("gluten_free_count") as string, 10);

      const existing = await dbAdmin.query.kitchenDailyNotes.findFirst({
        where: and(
          eq(kitchenDailyNotes.orgId, orgId),
          eq(kitchenDailyNotes.date, noteDate),
          rowInScope(kitchenDailyNotes, scope),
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
          .where(and(eq(kitchenDailyNotes.id, existing.id), eq(kitchenDailyNotes.orgId, orgId)));
      } else {
        // The partial unique indexes (event + date, and org + year + date for annual rows) make a
        // concurrent first save fail loudly rather than write a duplicate.
        await dbAdmin.insert(kitchenDailyNotes).values({
          year: scope.year,
          eventId: scopeEventId(scope),
          date: noteDate,
          orgId,
          ...values,
        });
      }

      invalidate.adminKitchen();
    },
    { action: "updateDailyNotes" },
  );
}
