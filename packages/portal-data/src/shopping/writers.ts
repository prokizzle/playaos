/**
 * Shopping writers (ADR-132: archived events are read-only). Each write runs in one transaction and
 * checks the row's event there, holding it FOR SHARE until commit, so an archive that commits after
 * the portal's rendered-scope check still refuses the write. Locks follow
 * context/knowledge/patterns/event-row-lock-order.md.
 *
 * Callers have already admitted the admin and re-authorized the rendered scope: these functions run
 * on dbAdmin and bypass RLS.
 */

import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, inventoryItems, inventoryLocations, shoppingItems } from "@playa-os/db/schema";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNull, ne, or, type SQL } from "drizzle-orm";

import { type EventRowScope, eventRowScope } from "../kitchen/scope";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";

type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/** The teams a shopping item can belong to: the `task_team` enum. */
export const SHOPPING_TEAMS = shoppingItems.team.enumValues;
export type ShoppingTeam = (typeof SHOPPING_TEAMS)[number];

/** The editable fields of a shopping item. The scope columns (event, year, org) are never part of it. */
export interface ShoppingItemPatch {
  title: string;
  quantity: number | null;
  unitCost: string | null;
  store: string | null;
  notes: string | null;
  assigneeId: string | null;
  team: ShoppingTeam | null;
  dueDate: string | null;
}

const TEAM_TO_INVENTORY_CATEGORY: Partial<Record<ShoppingTeam, "infrastructure" | "kitchen" | "power" | "water">> = {
  infrastructure: "infrastructure",
  kitchen: "kitchen",
  power: "power",
  water: "water",
};

/**
 * One shopping item, locked before its event as the lattice orders them. FOR NO KEY UPDATE unless
 * the caller deletes it: nothing changes a shopping item's key otherwise.
 */
async function lockShoppingItem(
  tx: Tx,
  orgId: string,
  itemId: string,
  where: SQL,
  mode: "no key update" | "update" = "no key update",
) {
  const [row] = await tx
    .select({
      id: shoppingItems.id,
      eventId: shoppingItems.eventId,
      status: shoppingItems.status,
      title: shoppingItems.title,
      quantity: shoppingItems.quantity,
      unitCost: shoppingItems.unitCost,
      team: shoppingItems.team,
    })
    .from(shoppingItems)
    .where(and(eq(shoppingItems.id, itemId.toLowerCase()), eq(shoppingItems.orgId, orgId), where))
    .limit(1)
    .for(mode);
  if (!row) throw new NotFoundError("Shopping item", itemId);
  return row;
}

/**
 * An event item's assignee must take part in that event: `shopping_items` keys its assignee to
 * `event_participations`. The participation row is held FOR SHARE until commit. FOR KEY SHARE (the
 * lock the update's foreign key takes) would not be enough: `setMemberEventAttendance` takes the row
 * FOR NO KEY UPDATE, which does not conflict with KEY SHARE, so the member could answer
 * `not_attending` between this check and the write. SHARE conflicts with it, so the flip waits.
 * Attendance writers lock nothing after the participation that this writer holds before it.
 */
async function lockActiveParticipation(tx: Tx, orgId: string, eventId: string, profileId: string): Promise<void> {
  const [row] = await tx
    .select({ id: eventParticipations.profileId })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
        eq(eventParticipations.status, "confirmed"),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
      ),
    )
    .limit(1)
    .for("share");
  if (!row) throw new ValidationError("The assignee does not take part in this event");
}

/** Add a shopping item to the scope. Lock order: org, event, insert. */
export async function addShoppingItem(orgId: string, scope: EventRowScope, title: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    await assertEventWritable(tx, orgId, scope.eventId);
    await tx.insert(shoppingItems).values({ title, year: scope.year, eventId: scope.eventId, orgId });
  });
}

/**
 * Edit a shopping item's fields. Lock order: org, the assignee's profile, the row, its event, the
 * assignee's participation, the update. Only the listed fields reach the update, so a caller that
 * spreads an `eventId` or `year` into the patch cannot move the row to another scope.
 */
export async function updateShoppingItem(
  orgId: string,
  scope: EventRowScope,
  itemId: string,
  patch: ShoppingItemPatch,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    // Postgres returns ids lowercase; a caller's uppercase id would miss the lock result.
    const assigneeId = patch.assigneeId?.toLowerCase() ?? null;
    await lockOrgKeyShare(tx, orgId);
    if (assigneeId) {
      const locked = await lockShelterProfiles(tx, orgId, [assigneeId]);
      if (!locked.has(assigneeId)) throw new NotFoundError("Member", assigneeId);
    }
    const row = await lockShoppingItem(tx, orgId, itemId, eventRowScope(shoppingItems, scope));
    await assertEventWritable(tx, orgId, row.eventId);
    if (row.eventId && assigneeId) await lockActiveParticipation(tx, orgId, row.eventId, assigneeId);

    await tx
      .update(shoppingItems)
      .set({
        title: patch.title,
        quantity: patch.quantity,
        unitCost: patch.unitCost,
        store: patch.store,
        notes: patch.notes,
        assigneeId,
        team: patch.team,
        dueDate: patch.dueDate,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(shoppingItems.id, row.id), eq(shoppingItems.orgId, orgId)));
  });
}

/** Mark a shopping item purchased or open again. A cancelled item stays cancelled. */
export async function toggleShoppingItem(
  orgId: string,
  scope: EventRowScope,
  itemId: string,
  completed: boolean,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const row = await lockShoppingItem(tx, orgId, itemId, eventRowScope(shoppingItems, scope));
    await assertEventWritable(tx, orgId, row.eventId);
    if (row.status === "cancelled") throw new ValidationError("Cannot toggle a cancelled item");
    const now = new Date().toISOString();
    await tx
      .update(shoppingItems)
      .set({ status: completed ? "completed" : "open", completedAt: completed ? now : null, updatedAt: now })
      .where(and(eq(shoppingItems.id, row.id), eq(shoppingItems.orgId, orgId)));
  });
}

/** Delete a shopping item. A delete makes no foreign-key check, so no org lock. */
export async function deleteShoppingItem(orgId: string, scope: EventRowScope, itemId: string): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const row = await lockShoppingItem(tx, orgId, itemId, eventRowScope(shoppingItems, scope), "update");
    await assertEventWritable(tx, orgId, row.eventId);
    await tx.delete(shoppingItems).where(and(eq(shoppingItems.id, row.id), eq(shoppingItems.orgId, orgId)));
  });
}

/** The org's "Unassigned" location: insert-or-nothing on (org, slug), so two conversions never race. */
async function defaultLocation(tx: Tx, orgId: string): Promise<string> {
  const [inserted] = await tx
    .insert(inventoryLocations)
    .values({ orgId, name: "Unassigned", slug: "unassigned" })
    .onConflictDoNothing({ target: [inventoryLocations.orgId, inventoryLocations.slug] })
    .returning({ id: inventoryLocations.id });
  if (inserted) return inserted.id;
  const [existing] = await tx
    .select({ id: inventoryLocations.id })
    .from(inventoryLocations)
    .where(and(eq(inventoryLocations.orgId, orgId), eq(inventoryLocations.slug, "unassigned")))
    .limit(1);
  if (!existing) throw new Error("Failed to create or find default inventory location");
  return existing.id;
}

/**
 * Link a locked shopping item to inventory: an existing item, or a new one pre-filled from the
 * shopping row at the default location. Inventory is org-level stock, so the inventory row has no
 * event and takes no event check of its own; the caller decides whether the shopping row's event
 * must be writable.
 */
async function linkToInventory(
  tx: Tx,
  orgId: string,
  row: Awaited<ReturnType<typeof lockShoppingItem>>,
  existingInventoryItemId: string | null,
): Promise<void> {
  let inventoryItemId = existingInventoryItemId?.toLowerCase() ?? null;
  if (inventoryItemId) {
    const [target] = await tx
      .select({ id: inventoryItems.id })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.id, inventoryItemId), eq(inventoryItems.orgId, orgId)))
      .limit(1)
      .for("key share");
    if (!target) throw new NotFoundError("Inventory item", inventoryItemId);
  } else {
    const locationId = await defaultLocation(tx, orgId);
    const [created] = await tx
      .insert(inventoryItems)
      .values({
        name: row.title,
        category: (row.team && TEAM_TO_INVENTORY_CATEGORY[row.team]) || "other",
        quantityOnHand: row.quantity ?? 0,
        unitCost: row.unitCost,
        locationId,
        orgId,
      })
      .returning({ id: inventoryItems.id });
    inventoryItemId = created.id;
  }
  await tx
    .update(shoppingItems)
    .set({ inventoryItemId, updatedAt: new Date().toISOString() })
    .where(and(eq(shoppingItems.id, row.id), eq(shoppingItems.orgId, orgId)));
}

/**
 * Convert a shopping item from the shopping page, within the scope that page rendered. An archived
 * event refuses it. Lock order: org, the row, its event, inventory, the link.
 */
export async function convertShoppingItemInScope(
  orgId: string,
  scope: EventRowScope,
  itemId: string,
  existingInventoryItemId: string | null,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const row = await lockShoppingItem(tx, orgId, itemId, eventRowScope(shoppingItems, scope));
    await assertEventWritable(tx, orgId, row.eventId);
    await linkToInventory(tx, orgId, row, existingInventoryItemId);
  });
}

/**
 * Convert a purchased, still-unlinked shopping item from the org-wide inventory page. Intentionally
 * allowed on archived events: recording stock that was bought is reconciliation, not editing the
 * event (playa-0i3qp.11.2.32). Only completed, unlinked rows qualify, never an open or cancelled
 * row or a second conversion.
 */
export async function convertPurchasedShoppingItem(
  orgId: string,
  itemId: string,
  existingInventoryItemId: string | null,
): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const purchased = and(eq(shoppingItems.status, "completed"), isNull(shoppingItems.inventoryItemId)) as SQL;
    const row = await lockShoppingItem(tx, orgId, itemId, purchased);
    await linkToInventory(tx, orgId, row, existingInventoryItemId);
  });
}
