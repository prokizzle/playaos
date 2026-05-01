"use client";

import { useRef, useState } from "react";

import type { InventoryLocationRow } from "./inventory.types";

interface InventoryItemFormProps {
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  locations: InventoryLocationRow[];
  createAction: (formData: FormData) => Promise<{ error?: string }>;
}

export function InventoryItemForm({ categories, categoryLabels, locations, createAction }: InventoryItemFormProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    setError(null);
    try {
      const result = await createAction(formData);
      if (result.error) {
        setError(result.error);
      } else {
        formRef.current?.reset();
        setIsExpanded(false);
      }
    } catch (_e) {
      setError("An unexpected error occurred");
    } finally {
      setIsPending(false);
    }
  }

  // No locations configured for this org — block item creation. Without this
  // guard, the required <select> renders with zero <option> elements and the
  // form is unsubmittable with no path forward.
  if (locations.length === 0) {
    return (
      <div className="alert alert-warning">
        <div className="flex flex-col gap-1">
          <span className="font-semibold">No inventory locations yet</span>
          <span className="text-sm">
            At least one storage location is required before creating inventory items. Contact a developer to seed
            initial locations for your camp.
          </span>
        </div>
      </div>
    );
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setIsExpanded(true)}>
        + Add Item
      </button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-lg">Add Inventory Item</h2>
      </div>
      <div className="p-6">
        {error && (
          <div role="alert" className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}
        <form ref={formRef} action={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <fieldset className="fieldset md:col-span-2">
              <label className="fieldset-legend" htmlFor="inventory-name">
                Item Name *
              </label>
              <input
                id="inventory-name"
                type="text"
                name="name"
                required
                placeholder="e.g., 50ft Extension Cord"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="inventory-category">
                Category *
              </label>
              <select
                id="inventory-category"
                name="category"
                required
                className="select select-bordered w-full bg-base-200"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryLabels[cat]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="inventory-location">
                Location *
              </label>
              <select
                id="inventory-location"
                name="locationId"
                required
                className="select select-bordered w-full bg-base-200"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="inventory-qty-on-hand">
                Qty On Hand
              </label>
              <input
                id="inventory-qty-on-hand"
                type="number"
                name="quantityOnHand"
                defaultValue="0"
                min="0"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="inventory-qty-needed">
                Qty Needed
              </label>
              <input
                id="inventory-qty-needed"
                type="number"
                name="quantityNeeded"
                defaultValue="0"
                min="0"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="inventory-unit-cost">
                Unit Cost ($)
              </label>
              <input
                id="inventory-unit-cost"
                type="number"
                name="unitCost"
                step="0.01"
                min="0"
                placeholder="0.00"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset md:col-span-2">
              <label className="fieldset-legend" htmlFor="inventory-purchase-url">
                Purchase URL
              </label>
              <input
                id="inventory-purchase-url"
                type="url"
                name="purchaseUrl"
                placeholder="https://amazon.com/..."
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="needToPurchase" className="checkbox checkbox-warning" />
                <span>Need to Purchase</span>
              </label>
            </fieldset>
          </div>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="inventory-description">
              Description
            </label>
            <input
              id="inventory-description"
              type="text"
              name="description"
              placeholder="Brief description..."
              className="input input-bordered w-full bg-base-200"
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="inventory-notes">
              Notes
            </label>
            <textarea
              id="inventory-notes"
              name="notes"
              placeholder="Additional notes..."
              className="textarea textarea-bordered w-full bg-base-200"
              rows={2}
            />
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Adding..." : "Add Item"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setIsExpanded(false)}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
