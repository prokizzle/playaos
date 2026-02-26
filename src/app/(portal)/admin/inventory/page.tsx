import Link from "next/link";

import { Sparkles } from "lucide-react";

import { invalidate } from "@/lib/cache";
import { requireUUID } from "@/lib/contracts";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import {
  CATEGORIES,
  type Category,
  categoryLabels,
  LOCATIONS,
  type Location,
  locationLabels,
  requireCategory,
  requireLocation,
} from "./inventory.types";
import { InventoryItemForm } from "./inventory-item-form";
import { InventoryTableRow } from "./inventory-table-row";

async function createItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  await requireAuth();
  const supabase = await createServiceClient();
  const year = new Date().getFullYear();

  const category = requireCategory(formData.get("category"));
  const location = requireLocation(formData.get("location"));

  const { error } = await supabase.from("inventory_items").insert({
    name: formData.get("name") as string,
    description: (formData.get("description") as string) || null,
    category,
    quantity_on_hand: parseInt(formData.get("quantityOnHand") as string, 10) || 0,
    quantity_needed: parseInt(formData.get("quantityNeeded") as string, 10) || 0,
    location,
    unit_cost: formData.get("unitCost") ? parseFloat(formData.get("unitCost") as string) : null,
    purchase_url: (formData.get("purchaseUrl") as string) || null,
    notes: (formData.get("notes") as string) || null,
    year,
  });

  if (error) {
    logError(error, { action: "createInventoryItem" });
    return { error: error.message };
  }

  invalidate.adminInventory();
  return {};
}

async function updateItem(formData: FormData) {
  "use server";
  await requireAuth();
  const supabase = await createServiceClient();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");
  const name = (formData.get("name") as string)?.trim();

  if (!name) return;

  const categoryValue = formData.get("category") as string | null;
  const category = categoryValue ? requireCategory(categoryValue) : undefined;
  const location = requireLocation(formData.get("location"));

  const { error } = await supabase
    .from("inventory_items")
    .update({
      name,
      description: (formData.get("description") as string) || null,
      category,
      location,
      quantity_on_hand: parseInt(formData.get("quantityOnHand") as string, 10) || 0,
      quantity_needed: parseInt(formData.get("quantityNeeded") as string, 10) || 0,
      unit_cost: formData.get("unitCost") ? parseFloat(formData.get("unitCost") as string) : null,
      purchase_url: (formData.get("purchaseUrl") as string) || null,
      notes: (formData.get("notes") as string) || null,
    })
    .eq("id", itemId);

  if (error) logError(error, { action: "updateInventoryItem", extra: { itemId } });
  invalidate.adminInventory();
}

async function deleteItem(formData: FormData) {
  "use server";
  await requireAuth();
  const supabase = await createServiceClient();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");

  const { error } = await supabase.from("inventory_items").delete().eq("id", itemId);
  if (error) logError(error, { action: "deleteInventoryItem" });
  invalidate.adminInventory();
}

export default async function AdminInventoryPage(props: {
  searchParams: Promise<{ category?: string; location?: string; view?: string }>;
}) {
  const searchParams = await props.searchParams;
  const supabase = await createServiceClient();

  // Build query with filters - no year filter (inventory is year-agnostic)
  let query = supabase.from("inventory_items").select("*").order("category").order("name");

  if (searchParams.category && searchParams.category !== "all") {
    query = query.eq("category", searchParams.category as Category);
  }

  if (searchParams.location && searchParams.location !== "all") {
    query = query.eq("location", searchParams.location as Location);
  }

  const isShoppingView = searchParams.view === "shopping";

  const [{ data: items }, shoppingResult] = await Promise.all([
    query,
    isShoppingView ? supabase.from("inventory_shopping_list").select("*") : Promise.resolve({ data: null }),
  ]);
  const shoppingList = shoppingResult.data;

  const totalItems = items?.reduce((sum, i) => sum + i.quantity_on_hand, 0) ?? 0;
  const needPurchase = items?.filter((i) => (i.quantity_needed ?? 0) > i.quantity_on_hand).length ?? 0;
  const shoppingTotal = shoppingList?.reduce((sum, i) => sum + (i.estimated_cost ?? 0), 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Inventory</h1>
          <p className="text-base-content/60">Track camp assets and equipment</p>
        </div>
        <Link href="/admin/inventory/smart-list" className="btn btn-primary btn-sm gap-2">
          <Sparkles className="h-4 w-4" />
          Smart Shopping List
        </Link>
      </div>

      {/* Add Item Form - at top so no scrolling to add */}
      {!isShoppingView && (
        <InventoryItemForm
          categories={CATEGORIES}
          categoryLabels={categoryLabels}
          locations={LOCATIONS}
          locationLabels={locationLabels}
          createAction={createItem}
        />
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{items?.length ?? 0}</div>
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
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="font-semibold text-lg">{isShoppingView ? "Shopping List" : "Inventory"}</h2>
            <div className="flex flex-wrap gap-2">
              {isShoppingView && (
                <InventoryItemForm
                  categories={CATEGORIES}
                  categoryLabels={categoryLabels}
                  locations={LOCATIONS}
                  locationLabels={locationLabels}
                  createAction={createItem}
                />
              )}
              <a href="/admin/inventory" className={`btn btn-sm ${!isShoppingView ? "btn-primary" : "btn-outline"}`}>
                All Items
              </a>
              <a
                href="/admin/inventory?view=shopping"
                className={`btn btn-sm ${isShoppingView ? "btn-primary" : "btn-outline"}`}
              >
                Shopping List
              </a>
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
                  className="select select-bordered select-sm w-full sm:w-36"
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
                  className="select select-bordered select-sm w-full sm:w-36"
                >
                  <option value="all">All Locations</option>
                  {LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {locationLabels[loc]}
                    </option>
                  ))}
                </select>
              </fieldset>
              <button type="submit" className="btn btn-sm btn-primary">
                Filter
              </button>
              <a href="/admin/inventory" className="btn btn-sm btn-outline">
                Clear
              </a>
            </form>
          </div>
        )}

        <div className="overflow-x-auto">
          {isShoppingView ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th className="text-right">Have</th>
                  <th className="text-right">Need</th>
                  <th className="text-right">To Buy</th>
                  <th className="text-right">Est. Cost</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                {shoppingList?.map((item) => (
                  <tr key={item.id}>
                    <td className="font-medium">{item.name}</td>
                    <td>
                      <span className="badge badge-outline">{categoryLabels[item.category as Category]}</span>
                    </td>
                    <td className="text-right font-mono">{item.quantity_on_hand}</td>
                    <td className="text-right font-mono">{item.quantity_needed}</td>
                    <td className="text-right font-bold font-mono text-warning">{item.quantity_to_buy}</td>
                    <td className="text-right font-mono">${(item.estimated_cost ?? 0).toLocaleString()}</td>
                    <td>
                      {item.purchase_url && (
                        <a
                          href={item.purchase_url}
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
                  <th>Category</th>
                  <th>Location</th>
                  <th className="text-right">Qty</th>
                  <th>Buy?</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items?.map((item) => (
                  <InventoryTableRow
                    key={item.id}
                    item={item}
                    categories={CATEGORIES}
                    categoryLabels={categoryLabels}
                    locations={LOCATIONS}
                    locationLabels={locationLabels}
                    updateAction={updateItem}
                    deleteAction={deleteItem}
                  />
                ))}
                {(!items || items.length === 0) && (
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
      </div>
    </div>
  );
}
