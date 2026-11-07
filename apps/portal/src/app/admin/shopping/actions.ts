"use server";

import { dbAdmin } from "@playa-os/db/client";
import { inventoryItems, inventoryLocations, shoppingItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import { listActiveEventParticipantIds } from "@/lib/active-event-participants";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { SHOPPING_STATUSES, type ShoppingStatus } from "./shopping.types";
import { shoppingScopeCondition } from "./shopping-scope";

const TEAM_TO_INVENTORY_CATEGORY: Record<string, "infrastructure" | "kitchen" | "power" | "water" | "other"> = {
  infrastructure: "infrastructure",
  kitchen: "kitchen",
  power: "power",
  water: "water",
};

function parseOptionalInt(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? n : null;
}

function parseOptionalCost(value: FormDataEntryValue | null): string | null {
  if (value == null || value === "") return null;
  const n = Number.parseFloat(String(value));
  return Number.isFinite(n) && n >= 0 ? n.toString() : null;
}

/**
 * Admit the caller and re-authorize the scope the page rendered (ADR-132). The page binds
 * `scopeToken`; it is never re-read from the event cookie, so a tab that switched events since
 * render still writes to the event its form showed.
 */
async function requireShoppingScope(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await resolveRenderedEventScope(
    delegatedScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, scope };
}

/** One shopping item by id, within the org and the rendered scope. A by-id write never crosses either. */
function itemInScope(itemId: string, orgId: string, scope: RenderableEventScope): SQL {
  return and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId), shoppingScopeCondition(scope)) as SQL;
}

/**
 * An event item's assignee must take part in that event: `shopping_items` keys its assignee to
 * `event_participations`, so anyone else would fail the foreign key. Annual items have no such rule.
 */
async function assertAssigneeInEvent(orgId: string, scope: RenderableEventScope, assigneeId: string | null) {
  if (scope.kind !== "event" || !assigneeId) return;
  const active = await listActiveEventParticipantIds(orgId, scope.event.id, [assigneeId]);
  if (!active.has(assigneeId)) throw new ValidationError("The assignee does not take part in this event");
}

export async function addShoppingItem(scopeToken: unknown, formData: FormData) {
  const title = (formData.get("title") as string | null)?.trim();

  return withErrorHandling(
    async () => {
      if (!title) throw new Error("Title is required");
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      const eventId = scope.kind === "event" ? scope.event.id : null;

      // The year is the rendered scope's, never the server clock's.
      await dbAdmin.insert(shoppingItems).values({ title, year: scope.year, eventId, orgId });
      invalidate.adminShopping();
    },
    { action: "addShoppingItem" },
  );
}

export async function updateShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");

      const title = (formData.get("title") as string | null)?.trim();
      if (!title) throw new Error("Title is required");

      const assigneeId = (formData.get("assigneeId") as string) || null;
      await assertAssigneeInEvent(orgId, scope, assigneeId);

      const updated = await dbAdmin
        .update(shoppingItems)
        .set({
          title,
          quantity: parseOptionalInt(formData.get("quantity")),
          unitCost: parseOptionalCost(formData.get("unitCost")),
          store: (formData.get("store") as string) || null,
          notes: (formData.get("notes") as string) || null,
          assigneeId,
          team: ((formData.get("team") as string) || null) as
            | "infrastructure"
            | "kitchen"
            | "power"
            | "water"
            | "entertainment"
            | "logistics"
            | "placement"
            | "general"
            | "lounge"
            | null,
          dueDate: (formData.get("dueDate") as string) || null,
          updatedAt: new Date().toISOString(),
        })
        .where(itemInScope(itemId, orgId, scope))
        .returning({ id: shoppingItems.id });
      if (updated.length === 0) throw new NotFoundError("Shopping item");

      invalidate.adminShopping();
    },
    { action: "updateShoppingItem", extra: { itemId } },
  );
}

export async function toggleShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const completed = formData.get("completed") === "true";

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");

      const nextStatus: ShoppingStatus = completed ? "completed" : "open";
      if (!SHOPPING_STATUSES.includes(nextStatus)) throw new Error(`Invalid status: ${nextStatus}`);

      const current = await dbAdmin.query.shoppingItems.findFirst({ where: itemInScope(itemId, orgId, scope) });
      if (!current) throw new NotFoundError("Shopping item");
      if (current.status === "cancelled") throw new Error("Cannot toggle a cancelled item");

      await dbAdmin
        .update(shoppingItems)
        .set({
          status: nextStatus,
          completedAt: completed ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString(),
        })
        .where(itemInScope(itemId, orgId, scope));

      invalidate.adminShopping();
    },
    { action: "toggleShoppingItem", extra: { itemId, completed } },
  );
}

export async function deleteShoppingItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");

      const deleted = await dbAdmin
        .delete(shoppingItems)
        .where(itemInScope(itemId, orgId, scope))
        .returning({ id: shoppingItems.id });
      if (deleted.length === 0) throw new NotFoundError("Shopping item");
      invalidate.adminShopping();
    },
    { action: "deleteShoppingItem", extra: { itemId } },
  );
}

async function getOrCreateDefaultLocation(orgId: string): Promise<string> {
  // Atomic insert-or-nothing on the (orgId, slug) unique constraint — a check-then-insert
  // here would race two concurrent conversions into a unique-violation on the second insert.
  const [inserted] = await dbAdmin
    .insert(inventoryLocations)
    .values({ orgId, name: "Unassigned", slug: "unassigned" })
    .onConflictDoNothing({ target: [inventoryLocations.orgId, inventoryLocations.slug] })
    .returning({ id: inventoryLocations.id });
  if (inserted) return inserted.id;

  const existing = await dbAdmin.query.inventoryLocations.findFirst({
    where: and(eq(inventoryLocations.orgId, orgId), eq(inventoryLocations.slug, "unassigned")),
  });
  if (!existing) throw new Error("Failed to create or find default inventory location");
  return existing.id;
}

/**
 * Converts a completed shopping item into an inventory item — either a new
 * one (pre-filled, default location) or linking to an existing one — and
 * marks the shopping item as converted. `itemWhere` picks the one shopping item and must carry the
 * org. Inventory is org-level stock, so the inventory row itself has no event.
 */
async function convertShoppingItem(orgId: string, itemWhere: SQL, existingInventoryItemId: string | null) {
  const shoppingItem = await dbAdmin.query.shoppingItems.findFirst({ where: itemWhere });
  if (!shoppingItem) throw new NotFoundError("Shopping item");

  let inventoryItemId = existingInventoryItemId;

  if (inventoryItemId) {
    requireUUID(inventoryItemId, "existingInventoryItemId");
    const target = await dbAdmin.query.inventoryItems.findFirst({
      where: and(eq(inventoryItems.id, inventoryItemId), eq(inventoryItems.orgId, orgId)),
    });
    if (!target) throw new Error("Inventory item not found");
  } else {
    const locationId = await getOrCreateDefaultLocation(orgId);
    const category = TEAM_TO_INVENTORY_CATEGORY[shoppingItem.team ?? ""] ?? "other";

    const [created] = await dbAdmin
      .insert(inventoryItems)
      .values({
        name: shoppingItem.title,
        category,
        quantityOnHand: shoppingItem.quantity ?? 0,
        unitCost: shoppingItem.unitCost,
        locationId,
        orgId,
      })
      .returning({ id: inventoryItems.id });
    inventoryItemId = created.id;
  }

  await dbAdmin.update(shoppingItems).set({ inventoryItemId, updatedAt: new Date().toISOString() }).where(itemWhere);

  invalidate.adminShopping();
  invalidate.adminInventory();
}

/** Convert a shopping item from the shopping page, limited to the scope that page rendered. */
export async function convertToInventoryItem(scopeToken: unknown, formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const existingInventoryItemId = (formData.get("existingInventoryItemId") as string) || null;

  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShoppingScope(scopeToken);
      requireUUID(itemId, "itemId");
      await convertShoppingItem(orgId, itemInScope(itemId, orgId, scope), existingInventoryItemId);
    },
    { action: "convertToInventoryItem", extra: { itemId } },
  );
}

/**
 * Convert a shopping item from the org-wide inventory page. That page lists every purchased,
 * unlinked item in the org regardless of event, because inventory is org-level stock, so this is
 * scoped to the org only. It writes inventory, so it takes the same operations gate as the kitchen
 * inventory actions.
 * Intentionally allowed on archived events: stock reconciliation (see playa-0i3qp.11.2.32 decisions).
 */
export async function convertPurchasedItemToInventory(formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const existingInventoryItemId = (formData.get("existingInventoryItemId") as string) || null;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      if (!(await hasAdminRole("operations"))) throw new ForbiddenError("Operations role required.");
      requireUUID(itemId, "itemId");
      // Only purchased, still-unlinked stock, as the inventory page lists it: the archived-event
      // exemption covers recorded purchases, never an open or cancelled row or a second conversion.
      const itemWhere = and(
        eq(shoppingItems.id, itemId),
        eq(shoppingItems.orgId, orgId),
        eq(shoppingItems.status, "completed"),
        isNull(shoppingItems.inventoryItemId),
      ) as SQL;
      await convertShoppingItem(orgId, itemWhere, existingInventoryItemId);
    },
    { action: "convertPurchasedItemToInventory", extra: { itemId } },
  );
}
