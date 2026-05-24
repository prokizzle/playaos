import Link from "next/link";

import { db } from "@playa-os/db/client";
import { inventoryItems, inventoryLocations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq } from "drizzle-orm";
import { Package } from "lucide-react";
import { z } from "zod";

import { InventoryItemForm } from "../../inventory/inventory-item-form";
import { InventoryTableRow } from "../../inventory/inventory-table-row";

function parseNonNegativeInt(value: FormDataEntryValue | null): number {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function parseOptionalUnitCost(value: FormDataEntryValue | null): string | null {
  if (value === null || value === "") return null;
  const n = Number.parseFloat(String(value));
  return Number.isFinite(n) && n >= 0 ? n.toString() : null;
}

async function createKitchenItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();

  const name = (formData.get("name") as string | null)?.trim();
  if (!name) return { error: "Name is required" };

  const locationId = formData.get("locationId") as string;
  requireUUID(locationId, "locationId");

  try {
    await db.insert(inventoryItems).values({
      name,
      description: (formData.get("description") as string) || null,
      category: "kitchen" as const,
      quantityOnHand: parseNonNegativeInt(formData.get("quantityOnHand")),
      quantityNeeded: parseNonNegativeInt(formData.get("quantityNeeded")),
      locationId,
      unitCost: parseOptionalUnitCost(formData.get("unitCost")),
      purchaseUrl: (formData.get("purchaseUrl") as string) || null,
      notes: (formData.get("notes") as string) || null,
      year: new Date().getFullYear(),
      orgId,
    });
  } catch (error) {
    logError(error, { action: "createKitchenInventoryItem" });
    return { error: error instanceof Error ? error.message : "Failed to create item" };
  }

  invalidate.adminInventory();
  invalidate.adminKitchen();
  return {};
}

async function updateKitchenItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");
  const name = (formData.get("name") as string)?.trim();

  if (!name) return { error: "Name is required" };

  const locationId = formData.get("locationId") as string;
  requireUUID(locationId, "locationId");

  try {
    await db
      .update(inventoryItems)
      .set({
        name,
        description: (formData.get("description") as string) || null,
        locationId,
        quantityOnHand: parseNonNegativeInt(formData.get("quantityOnHand")),
        quantityNeeded: parseNonNegativeInt(formData.get("quantityNeeded")),
        unitCost: parseOptionalUnitCost(formData.get("unitCost")),
        purchaseUrl: (formData.get("purchaseUrl") as string) || null,
        notes: (formData.get("notes") as string) || null,
      })
      .where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "updateKitchenInventoryItem", extra: { itemId } });
    return { error: error instanceof Error ? error.message : "Failed to update item" };
  }

  invalidate.adminInventory();
  invalidate.adminKitchen();
  return {};
}

async function deleteItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");

  try {
    await db.delete(inventoryItems).where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "deleteInventoryItem" });
    return { error: error instanceof Error ? error.message : "Failed to delete item" };
  }

  invalidate.adminInventory();
  invalidate.adminKitchen();
  return {};
}

export default async function KitchenInventoryPage(props: { searchParams: Promise<{ location?: string }> }) {
  const searchParams = await props.searchParams;
  const { orgId } = await requireAdminContext();

  const conditions = [eq(inventoryItems.category, "kitchen"), eq(inventoryItems.orgId, orgId)];

  if (
    searchParams.location &&
    searchParams.location !== "all" &&
    z.string().uuid().safeParse(searchParams.location).success
  ) {
    conditions.push(eq(inventoryItems.locationId, searchParams.location));
  }

  const [items, locations] = await Promise.all([
    db
      .select({
        id: inventoryItems.id,
        name: inventoryItems.name,
        description: inventoryItems.description,
        category: inventoryItems.category,
        locationId: inventoryItems.locationId,
        locationName: inventoryLocations.name,
        quantityOnHand: inventoryItems.quantityOnHand,
        quantityNeeded: inventoryItems.quantityNeeded,
        unitCost: inventoryItems.unitCost,
        purchaseUrl: inventoryItems.purchaseUrl,
        notes: inventoryItems.notes,
      })
      .from(inventoryItems)
      .innerJoin(
        inventoryLocations,
        and(eq(inventoryItems.locationId, inventoryLocations.id), eq(inventoryItems.orgId, inventoryLocations.orgId)),
      )
      .where(and(...conditions))
      .orderBy(asc(inventoryItems.name)),
    db
      .select({
        id: inventoryLocations.id,
        name: inventoryLocations.name,
        slug: inventoryLocations.slug,
        sortOrder: inventoryLocations.sortOrder,
      })
      .from(inventoryLocations)
      .where(eq(inventoryLocations.orgId, orgId))
      .orderBy(asc(inventoryLocations.sortOrder)),
  ]);

  const typedLocations = locations;
  const hasLocations = typedLocations.length > 0;
  const totalItems = items.reduce((sum, i) => sum + i.quantityOnHand, 0);
  const needPurchase = items.filter((i) => (i.quantityNeeded ?? 0) > i.quantityOnHand).length;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-3xl">
            <Package className="h-7 w-7" />
            Kitchen Inventory
          </h1>
          <p className="text-base-content/60">
            Kitchen supplies and equipment{" "}
            <Link href="/admin/inventory" className="link link-primary text-sm">
              View all inventory
            </Link>
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{items.length}</div>
            <div className="text-base-content/60 text-sm">Item Types</div>
          </div>
        </div>
        <div className="card border border-primary/30 bg-primary/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-primary">{totalItems}</div>
            <div className="text-base-content/60 text-sm">Total Items</div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">{needPurchase}</div>
            <div className="text-base-content/60 text-sm">Need to Buy</div>
          </div>
        </div>
      </div>

      {/* Filter & Table */}
      <SectionCard noPadding>
        <div className="border-base-300 border-b bg-base-200/50 p-4">
          <form className="flex flex-wrap gap-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend sr-only" htmlFor="filter-location">
                Location
              </label>
              <select
                id="filter-location"
                name="location"
                defaultValue={searchParams.location || "all"}
                className="select select-bordered select-sm w-full bg-base-200 sm:w-36"
              >
                <option value="all">All Locations</option>
                {typedLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </fieldset>
            <button type="submit" className="btn btn-sm btn-primary">
              Filter
            </button>
            <a href="/admin/kitchen/inventory" className="btn btn-sm btn-outline">
              Clear
            </a>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Location</th>
                <th className="text-right">Qty</th>
                <th>Buy?</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <InventoryTableRow
                  key={item.id}
                  item={item}
                  categories={["kitchen"]}
                  categoryLabels={{ kitchen: "Kitchen" }}
                  locations={typedLocations}
                  updateAction={updateKitchenItem}
                  deleteAction={deleteItem}
                  showCategory={false}
                />
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-base-content/60">
                    No kitchen inventory items yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Add Item Form - category locked to kitchen */}
      {hasLocations ? (
        <InventoryItemForm
          categories={["kitchen"]}
          categoryLabels={{ kitchen: "Kitchen" }}
          locations={typedLocations}
          createAction={createKitchenItem}
        />
      ) : (
        <SectionCard>
          <p className="text-base-content/60 text-sm">
            Add an inventory location before creating kitchen items.{" "}
            <a href="/admin/inventory" className="link link-primary">
              Go to Inventory settings
            </a>
          </p>
        </SectionCard>
      )}
    </div>
  );
}
