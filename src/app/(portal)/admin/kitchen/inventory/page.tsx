import Link from "next/link";

import { Package } from "lucide-react";

import { invalidate } from "@/lib/cache";
import { requireUUID } from "@/lib/contracts";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { LOCATIONS, type Location, locationLabels, requireLocation } from "../../inventory/inventory.types";
import { InventoryItemForm } from "../../inventory/inventory-item-form";
import { InventoryTableRow } from "../../inventory/inventory-table-row";

async function createKitchenItem(formData: FormData): Promise<{ error?: string }> {
  "use server";
  await requireAuth();
  const supabase = await createServiceClient();

  const location = requireLocation(formData.get("location"));

  const { error } = await supabase.from("inventory_items").insert({
    name: formData.get("name") as string,
    description: (formData.get("description") as string) || null,
    category: "kitchen" as const,
    quantity_on_hand: parseInt(formData.get("quantityOnHand") as string, 10) || 0,
    quantity_needed: parseInt(formData.get("quantityNeeded") as string, 10) || 0,
    location,
    unit_cost: formData.get("unitCost") ? parseFloat(formData.get("unitCost") as string) : null,
    purchase_url: (formData.get("purchaseUrl") as string) || null,
    notes: (formData.get("notes") as string) || null,
    year: new Date().getFullYear(),
  });

  if (error) {
    logError(error, { action: "createKitchenInventoryItem" });
    return { error: error.message };
  }

  invalidate.adminInventory();
  invalidate.adminKitchen();
  return {};
}

async function updateKitchenItem(formData: FormData) {
  "use server";
  await requireAuth();
  const supabase = await createServiceClient();
  const itemId = formData.get("itemId") as string;
  requireUUID(itemId, "itemId");
  const name = (formData.get("name") as string)?.trim();

  if (!name) return;

  const location = requireLocation(formData.get("location"));

  const { error } = await supabase
    .from("inventory_items")
    .update({
      name,
      description: (formData.get("description") as string) || null,
      location,
      quantity_on_hand: parseInt(formData.get("quantityOnHand") as string, 10) || 0,
      quantity_needed: parseInt(formData.get("quantityNeeded") as string, 10) || 0,
      unit_cost: formData.get("unitCost") ? parseFloat(formData.get("unitCost") as string) : null,
      purchase_url: (formData.get("purchaseUrl") as string) || null,
      notes: (formData.get("notes") as string) || null,
    })
    .eq("id", itemId);

  if (error) logError(error, { action: "updateKitchenInventoryItem", extra: { itemId } });
  invalidate.adminInventory();
  invalidate.adminKitchen();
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
  invalidate.adminKitchen();
}

export default async function KitchenInventoryPage(props: { searchParams: Promise<{ location?: string }> }) {
  const searchParams = await props.searchParams;
  const supabase = await createServiceClient();

  let query = supabase.from("inventory_items").select("*").eq("category", "kitchen").order("name");

  if (searchParams.location && searchParams.location !== "all") {
    query = query.eq("location", searchParams.location as Location);
  }

  const { data: items } = await query;

  const totalItems = items?.reduce((sum, i) => sum + i.quantity_on_hand, 0) ?? 0;
  const needPurchase = items?.filter((i) => (i.quantity_needed ?? 0) > i.quantity_on_hand).length ?? 0;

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
      </div>

      {/* Filter & Table */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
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
              {items?.map((item) => (
                <InventoryTableRow
                  key={item.id}
                  item={item}
                  categories={["kitchen"]}
                  categoryLabels={{ kitchen: "Kitchen" }}
                  locations={LOCATIONS}
                  locationLabels={locationLabels}
                  updateAction={updateKitchenItem}
                  deleteAction={deleteItem}
                  showCategory={false}
                />
              ))}
              {(!items || items.length === 0) && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-base-content/60">
                    No kitchen inventory items yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Item Form - category locked to kitchen */}
      <InventoryItemForm
        categories={["kitchen"]}
        categoryLabels={{ kitchen: "Kitchen" }}
        locations={LOCATIONS}
        locationLabels={locationLabels}
        createAction={createKitchenItem}
      />
    </div>
  );
}
