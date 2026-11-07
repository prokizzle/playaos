import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { inventoryItems, inventoryLocations, inventoryShoppingList, shoppingItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, Card } from "@playaos/ui-kit";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Sparkles } from "lucide-react";
import { z } from "zod";

import { requireEventFeature } from "@/lib/event-features";

import { convertPurchasedItemToInventory } from "../shopping/actions";
import { CATEGORIES, type Category, categoryLabels, requireCategory } from "./inventory.types";
import { InventoryItemForm } from "./inventory-item-form";
import { InventoryTableRow } from "./inventory-table-row";
import { RecentlyPurchased } from "./recently-purchased";

// parseInt(...) || 0 silently turned negative or non-numeric input into 0,
// and Number.parseFloat(...).toString() would persist literal "NaN" for
// malformed cost strings. Centralize the coercion so create/update share
// the same hardened parsing.
function parseNonNegativeInt(value: FormDataEntryValue | null): number {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function parseOptionalUnitCost(value: FormDataEntryValue | null): string | null {
  if (value === null || value === "") return null;
  const n = Number.parseFloat(String(value));
  return Number.isFinite(n) && n >= 0 ? n.toString() : null;
}

async function createItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();

  const name = (formData.get("name") as string | null)?.trim();
  if (!name) return { error: "Name is required" };

  const category = requireCategory(formData.get("category"));
  const locationId = formData.get("locationId") as string;
  requireUUID(locationId, "locationId");

  try {
    await dbAdmin.insert(inventoryItems).values({
      name,
      description: (formData.get("description") as string) || null,
      category,
      quantityOnHand: parseNonNegativeInt(formData.get("quantityOnHand")),
      quantityNeeded: parseNonNegativeInt(formData.get("quantityNeeded")),
      locationId,
      unitCost: parseOptionalUnitCost(formData.get("unitCost")),
      purchaseUrl: (formData.get("purchaseUrl") as string) || null,
      notes: (formData.get("notes") as string) || null,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "createInventoryItem" });
    return { error: "Failed to create item" };
  }

  invalidate.adminInventory();
  return {};
}

async function updateItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");
  const name = (formData.get("name") as string)?.trim();

  if (!name) return { error: "Name is required" };

  const categoryValue = formData.get("category") as string | null;
  const category = categoryValue ? requireCategory(categoryValue) : undefined;
  const locationId = formData.get("locationId") as string;
  requireUUID(locationId, "locationId");

  try {
    await dbAdmin
      .update(inventoryItems)
      .set({
        name,
        description: (formData.get("description") as string) || null,
        ...(category !== undefined ? { category } : {}),
        locationId,
        quantityOnHand: parseNonNegativeInt(formData.get("quantityOnHand")),
        quantityNeeded: parseNonNegativeInt(formData.get("quantityNeeded")),
        unitCost: parseOptionalUnitCost(formData.get("unitCost")),
        purchaseUrl: (formData.get("purchaseUrl") as string) || null,
        notes: (formData.get("notes") as string) || null,
      })
      .where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "updateInventoryItem", extra: { itemId } });
    return { error: "Failed to update item" };
  }

  invalidate.adminInventory();
  return {};
}

async function deleteItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireAdminContext();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");

  try {
    await dbAdmin.delete(inventoryItems).where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)));
  } catch (error) {
    // The UI used to log + return as if delete succeeded, then the modal
    // would close on a still-existing row. Propagate so the caller can
    // surface the failure instead.
    logError(error, { action: "deleteInventoryItem", extra: { itemId } });
    return { error: "Failed to delete item" };
  }

  invalidate.adminInventory();
  return {};
}

export default async function AdminInventoryPage(props: {
  searchParams: Promise<{ category?: string; location?: string; view?: string }>;
}) {
  const searchParams = await props.searchParams;
  const { orgId } = await requireAdminContext();
  await requireEventFeature("InventoryManagement", "admin");

  const conditions = [eq(inventoryItems.orgId, orgId)];

  if (
    searchParams.category &&
    searchParams.category !== "all" &&
    (CATEGORIES as readonly string[]).includes(searchParams.category)
  ) {
    // Validate against the enum before pushing into the WHERE — an arbitrary
    // `?category=foo` would otherwise hit a Postgres enum cast error (500).
    conditions.push(eq(inventoryItems.category, searchParams.category as Category));
  }

  if (
    searchParams.location &&
    searchParams.location !== "all" &&
    z.string().uuid().safeParse(searchParams.location).success
  ) {
    conditions.push(eq(inventoryItems.locationId, searchParams.location));
  }

  const isShoppingView = searchParams.view === "shopping";

  const [items, locations, shoppingList, recentlyPurchased] = await Promise.all([
    dbAdmin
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
      .orderBy(inventoryItems.category, inventoryItems.name),
    dbAdmin
      .select({
        id: inventoryLocations.id,
        name: inventoryLocations.name,
        slug: inventoryLocations.slug,
        sortOrder: inventoryLocations.sortOrder,
      })
      .from(inventoryLocations)
      .where(eq(inventoryLocations.orgId, orgId))
      .orderBy(asc(inventoryLocations.sortOrder)),
    isShoppingView
      ? dbAdmin.select().from(inventoryShoppingList).where(eq(inventoryShoppingList.orgId, orgId))
      : Promise.resolve(null),
    dbAdmin
      .select({
        id: shoppingItems.id,
        title: shoppingItems.title,
        quantity: shoppingItems.quantity,
        unitCost: shoppingItems.unitCost,
        completedAt: shoppingItems.completedAt,
      })
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.orgId, orgId),
          eq(shoppingItems.status, "completed"),
          isNull(shoppingItems.inventoryItemId),
        ),
      )
      .orderBy(asc(shoppingItems.completedAt)),
  ]);

  const typedLocations = locations;
  const totalItems = items.reduce((sum, i) => sum + i.quantityOnHand, 0);
  const needPurchase = items.filter((i) => (i.quantityNeeded ?? 0) > i.quantityOnHand).length;
  const shoppingTotal = shoppingList?.reduce((sum, i) => sum + Number(i.estimatedCost ?? 0), 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Inventory</h1>
          <p className="text-base-content/60">Track camp assets and equipment</p>
        </div>
        <Button asChild variant="primary" size="sm" className="gap-2">
          <Link href="/admin/inventory/smart-list">
            <Sparkles className="h-4 w-4" />
            Smart Shopping List
          </Link>
        </Button>
      </div>

      {!isShoppingView && recentlyPurchased.length > 0 && (
        <RecentlyPurchased items={recentlyPurchased} convertAction={convertPurchasedItemToInventory} />
      )}

      {/* Add Item Form - at top so no scrolling to add */}
      {!isShoppingView && (
        <InventoryItemForm
          categories={CATEGORIES}
          categoryLabels={categoryLabels}
          locations={typedLocations}
          createAction={createItem}
        />
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">${shoppingTotal.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Est. Shopping</div>
          </div>
        </div>
      </div>

      {/* View Toggle & Filters */}
      <Card noPadding>
        <div className="border-base-300 border-b p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="font-semibold text-lg">{isShoppingView ? "Shopping List" : "Inventory"}</h2>
            <div className="flex flex-wrap gap-2">
              {isShoppingView && (
                <InventoryItemForm
                  categories={CATEGORIES}
                  categoryLabels={categoryLabels}
                  locations={typedLocations}
                  createAction={createItem}
                />
              )}
              <Button asChild variant={!isShoppingView ? "primary" : "outline"} size="sm">
                <a href="/admin/inventory">All Items</a>
              </Button>
              <Button asChild variant={isShoppingView ? "primary" : "outline"} size="sm">
                <a href="/admin/inventory?view=shopping">Shopping List</a>
              </Button>
            </div>
          </div>
        </div>

        {!isShoppingView && (
          <div className="border-base-300 border-b bg-base-200/50 p-4">
            <form className="flex flex-wrap gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend sr-only" htmlFor="filter-category">
                  Category
                </label>
                <select
                  id="filter-category"
                  name="category"
                  defaultValue={searchParams.category || "all"}
                  className="select select-bordered select-sm w-full bg-base-200 sm:w-36"
                >
                  <option value="all">All Categories</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {categoryLabels[cat]}
                    </option>
                  ))}
                </select>
              </fieldset>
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
              <Button variant="primary" size="sm" type="submit">
                Filter
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/admin/inventory">Clear</a>
              </Button>
            </form>
          </div>
        )}

        <div className="overflow-x-auto">
          {isShoppingView ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="hidden md:table-cell">Category</th>
                  <th className="hidden text-right lg:table-cell">Have</th>
                  <th className="hidden text-right lg:table-cell">Need</th>
                  <th className="text-right">To Buy</th>
                  <th className="text-right">Est. Cost</th>
                  <th className="hidden sm:table-cell">Link</th>
                </tr>
              </thead>
              <tbody>
                {shoppingList?.map((item) => (
                  <tr key={item.id}>
                    <td className="font-medium">{item.name}</td>
                    <td className="hidden md:table-cell">
                      <span className="badge badge-outline">{categoryLabels[item.category as Category]}</span>
                    </td>
                    <td className="hidden text-right font-mono lg:table-cell">{item.quantityOnHand}</td>
                    <td className="hidden text-right font-mono lg:table-cell">{item.quantityNeeded}</td>
                    <td className="text-right font-bold font-mono text-warning">{item.quantityToBuy}</td>
                    <td className="text-right font-mono">${Number(item.estimatedCost ?? 0).toLocaleString()}</td>
                    <td className="hidden sm:table-cell">
                      {item.purchaseUrl && (
                        <a
                          href={item.purchaseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="link link-primary text-sm"
                        >
                          Buy
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
                {(!shoppingList || shoppingList.length === 0) && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-base-content/60">
                      No items need purchasing
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="hidden md:table-cell">Category</th>
                  <th className="hidden sm:table-cell">Location</th>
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
                    categories={CATEGORIES}
                    categoryLabels={categoryLabels}
                    locations={typedLocations}
                    updateAction={updateItem}
                    deleteAction={deleteItem}
                  />
                ))}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-base-content/60">
                      No inventory items yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
