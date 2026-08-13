"use server";

import { dbAdmin } from "@playa-os/db/client";
import { inventoryItems, inventoryLocations, shoppingItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { SHOPPING_STATUSES, type ShoppingStatus } from "./shopping.types";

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

export async function addShoppingItem(formData: FormData) {
  const title = (formData.get("title") as string | null)?.trim();

  return withErrorHandling(
    async () => {
      if (!title) throw new Error("Title is required");
      const { orgId } = await requireAdminContext();
      const year = new Date().getFullYear();

      await dbAdmin.insert(shoppingItems).values({ title, year, orgId });
      invalidate.adminShopping();
    },
    { action: "addShoppingItem" },
  );
}

export async function updateShoppingItem(formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      requireUUID(itemId, "itemId");

      const title = (formData.get("title") as string | null)?.trim();
      if (!title) throw new Error("Title is required");

      await dbAdmin
        .update(shoppingItems)
        .set({
          title,
          quantity: parseOptionalInt(formData.get("quantity")),
          unitCost: parseOptionalCost(formData.get("unitCost")),
          store: (formData.get("store") as string) || null,
          notes: (formData.get("notes") as string) || null,
          assigneeId: (formData.get("assigneeId") as string) || null,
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
        .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)));

      invalidate.adminShopping();
    },
    { action: "updateShoppingItem", extra: { itemId } },
  );
}

export async function toggleShoppingItem(formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const completed = formData.get("completed") === "true";

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      requireUUID(itemId, "itemId");

      const nextStatus: ShoppingStatus = completed ? "completed" : "open";
      if (!SHOPPING_STATUSES.includes(nextStatus)) throw new Error(`Invalid status: ${nextStatus}`);

      const current = await dbAdmin.query.shoppingItems.findFirst({
        where: and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)),
      });
      if (!current) throw new Error("Shopping item not found");
      if (current.status === "cancelled") throw new Error("Cannot toggle a cancelled item");

      await dbAdmin
        .update(shoppingItems)
        .set({
          status: nextStatus,
          completedAt: completed ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)));

      invalidate.adminShopping();
    },
    { action: "toggleShoppingItem", extra: { itemId, completed } },
  );
}

export async function deleteShoppingItem(formData: FormData) {
  const itemId = formData.get("itemId") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      requireUUID(itemId, "itemId");

      await dbAdmin.delete(shoppingItems).where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)));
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
 * marks the shopping item as converted.
 */
export async function convertToInventoryItem(formData: FormData) {
  const itemId = formData.get("itemId") as string;
  const existingInventoryItemId = (formData.get("existingInventoryItemId") as string) || null;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      requireUUID(itemId, "itemId");

      const shoppingItem = await dbAdmin.query.shoppingItems.findFirst({
        where: and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)),
      });
      if (!shoppingItem) throw new Error("Shopping item not found");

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

      await dbAdmin
        .update(shoppingItems)
        .set({ inventoryItemId, updatedAt: new Date().toISOString() })
        .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.orgId, orgId)));

      invalidate.adminShopping();
      invalidate.adminInventory();
    },
    { action: "convertToInventoryItem", extra: { itemId } },
  );
}
