/**
 * Kitchen writers: menu items, their ingredients and daily notes (ADR-132: archived events are
 * read-only). Each write runs in one transaction and checks the row's event there, holding it FOR
 * SHARE until commit, so an archive that commits after the portal's rendered-scope check still
 * refuses the write. Locks follow context/knowledge/patterns/event-row-lock-order.md.
 *
 * Callers have already admitted an operations admin and re-authorized the rendered scope: these
 * functions run on dbAdmin and bypass RLS.
 */

import { dbAdmin } from "@playa-os/db/client";
import { kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";
import { type EventRowScope, eventRowScope } from "./scope";

type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/** The editable fields of a menu item. The scope columns (event, year, org) are never part of it. */
export interface MenuItemPatch {
  name: string;
  description: string | null;
  stationAssignment: string | null;
  leadAssignment: string | null;
  prepNotes: string | null;
  isVegan: boolean;
  isVegetarian: boolean;
  isGlutenFree: boolean;
}

export interface NewMenuItem extends MenuItemPatch {
  date: string;
  mealType: string;
}

export interface NewIngredient {
  ingredient: string;
  quantityPerPerson: string | null;
  unit: string | null;
  notes: string | null;
}

export interface DailyNotesValues {
  notes: string | null;
  headcountEstimate: number | null;
  veganCount: number | null;
  vegetarianCount: number | null;
  glutenFreeCount: number | null;
}

/**
 * Only the listed fields reach the update: a caller that spreads extra keys (an `eventId`, a `year`)
 * into the patch cannot move a row to another scope.
 */
function menuItemFields(patch: MenuItemPatch): MenuItemPatch {
  return {
    name: patch.name,
    description: patch.description,
    stationAssignment: patch.stationAssignment,
    leadAssignment: patch.leadAssignment,
    prepNotes: patch.prepNotes,
    isVegan: patch.isVegan,
    isVegetarian: patch.isVegetarian,
    isGlutenFree: patch.isGlutenFree,
  };
}

/**
 * The org, then the acting admin's profile. The row's `created_by` foreign key takes that profile
 * FOR KEY SHARE at the write; a registration holds its member's profile FOR UPDATE and then waits
 * for the event, so reaching the profile only after the event could deadlock with it (40P01).
 */
async function lockOrgAndActor(tx: Tx, orgId: string, actorId: string): Promise<string> {
  // Postgres returns ids lowercase; a caller's uppercase id would miss the lock result.
  const actor = actorId.toLowerCase();
  await lockOrgKeyShare(tx, orgId);
  const locked = await lockShelterProfiles(tx, orgId, [actor]);
  if (!locked.has(actor)) throw new NotFoundError("Member", actor);
  return actor;
}

/**
 * One menu item in the scope, locked before its event as the lattice orders them. FOR NO KEY UPDATE,
 * not FOR UPDATE: an ingredient insert takes its menu item FOR KEY SHARE, which FOR UPDATE would block.
 */
async function lockMenuItem(tx: Tx, orgId: string, scope: EventRowScope, itemId: string) {
  const [row] = await tx
    .select({ id: menuItems.id, eventId: menuItems.eventId })
    .from(menuItems)
    .where(and(eq(menuItems.id, itemId.toLowerCase()), eq(menuItems.orgId, orgId), eventRowScope(menuItems, scope)))
    .limit(1)
    .for("no key update");
  if (!row) throw new NotFoundError("Menu item", itemId);
  return row;
}

/** Create a menu item in the scope. Lock order: org, actor profile, event, insert. */
export async function createMenuItem(
  orgId: string,
  scope: EventRowScope,
  actorId: string,
  item: NewMenuItem,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const createdBy = await lockOrgAndActor(tx, orgId, actorId);
    await assertEventWritable(tx, orgId, scope.eventId);
    await tx.insert(menuItems).values({
      ...menuItemFields(item),
      date: item.date,
      mealType: item.mealType,
      year: scope.year,
      eventId: scope.eventId,
      createdBy,
      orgId,
    });
  });
}

/** Edit a menu item's fields. No foreign-key column changes, so no org or profile lock. */
export async function updateMenuItem(
  orgId: string,
  scope: EventRowScope,
  itemId: string,
  patch: MenuItemPatch,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const row = await lockMenuItem(tx, orgId, scope, itemId);
    await assertEventWritable(tx, orgId, row.eventId);
    await tx
      .update(menuItems)
      .set({ ...menuItemFields(patch), updatedAt: new Date().toISOString() })
      .where(and(eq(menuItems.id, row.id), eq(menuItems.orgId, orgId)));
  });
}

/** Soft-delete a menu item (`is_active = false`). */
export async function deactivateMenuItem(orgId: string, scope: EventRowScope, itemId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const row = await lockMenuItem(tx, orgId, scope, itemId);
    await assertEventWritable(tx, orgId, row.eventId);
    await tx
      .update(menuItems)
      .set({ isActive: false })
      .where(and(eq(menuItems.id, row.id), eq(menuItems.orgId, orgId)));
  });
}

/**
 * Add an ingredient to a menu item in the scope. The same-event foreign key is MATCH SIMPLE (a null
 * event skips it), so the parent's scope is checked here and its event copied. Lock order: org, the
 * parent FOR KEY SHARE (the lock the insert's foreign key takes anyway), its event, insert.
 */
export async function addIngredient(
  orgId: string,
  scope: EventRowScope,
  menuItemId: string,
  ingredient: NewIngredient,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const [parent] = await tx
      .select({ id: menuItems.id, eventId: menuItems.eventId })
      .from(menuItems)
      .where(
        and(eq(menuItems.id, menuItemId.toLowerCase()), eq(menuItems.orgId, orgId), eventRowScope(menuItems, scope)),
      )
      .limit(1)
      .for("key share");
    if (!parent) throw new NotFoundError("Menu item", menuItemId);
    await assertEventWritable(tx, orgId, parent.eventId);
    await tx.insert(menuIngredients).values({
      ingredient: ingredient.ingredient,
      quantityPerPerson: ingredient.quantityPerPerson,
      unit: ingredient.unit,
      notes: ingredient.notes,
      menuItemId: parent.id,
      eventId: parent.eventId,
      orgId,
    });
  });
}

/**
 * Remove an ingredient whose menu item is in the scope. A delete makes no foreign-key check, so no
 * org lock: the ingredient FOR UPDATE, its event, the delete.
 */
export async function removeIngredient(orgId: string, scope: EventRowScope, ingredientId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: menuIngredients.id, eventId: menuItems.eventId })
      .from(menuIngredients)
      .innerJoin(menuItems, and(eq(menuItems.id, menuIngredients.menuItemId), eq(menuItems.orgId, orgId)))
      .where(
        and(
          eq(menuIngredients.id, ingredientId.toLowerCase()),
          eq(menuIngredients.orgId, orgId),
          eventRowScope(menuItems, scope),
        ),
      )
      .limit(1)
      .for("update", { of: menuIngredients });
    if (!owned) throw new NotFoundError("Ingredient", ingredientId);
    await assertEventWritable(tx, orgId, owned.eventId);
    await tx.delete(menuIngredients).where(and(eq(menuIngredients.id, owned.id), eq(menuIngredients.orgId, orgId)));
  });
}

/**
 * Save one day's kitchen notes in the scope: update the day's row, or create it. Lock order: org,
 * actor profile (the row's `created_by`), the day's row FOR NO KEY UPDATE, the event, the write. Two
 * concurrent first saves still fail loudly on the partial unique indexes rather than duplicate.
 */
export async function saveDailyNotes(
  orgId: string,
  scope: EventRowScope,
  actorId: string,
  date: string,
  values: DailyNotesValues,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const createdBy = await lockOrgAndActor(tx, orgId, actorId);
    const [existing] = await tx
      .select({ id: kitchenDailyNotes.id })
      .from(kitchenDailyNotes)
      .where(
        and(
          eq(kitchenDailyNotes.orgId, orgId),
          eq(kitchenDailyNotes.date, date),
          eventRowScope(kitchenDailyNotes, scope),
        ),
      )
      .limit(1)
      .for("no key update");
    await assertEventWritable(tx, orgId, scope.eventId);

    const row = {
      notes: values.notes,
      headcountEstimate: values.headcountEstimate,
      veganCount: values.veganCount,
      vegetarianCount: values.vegetarianCount,
      glutenFreeCount: values.glutenFreeCount,
      createdBy,
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      await tx
        .update(kitchenDailyNotes)
        .set(row)
        .where(and(eq(kitchenDailyNotes.id, existing.id), eq(kitchenDailyNotes.orgId, orgId)));
      return;
    }
    await tx.insert(kitchenDailyNotes).values({ ...row, year: scope.year, eventId: scope.eventId, date, orgId });
  });
}
