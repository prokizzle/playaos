"use client";

import { useRef, useState } from "react";

import { Button, Card, Field, Input, Select } from "@playaos/ui-kit";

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
  // Form-level alert kept inline (DaisyUI `alert`) — Alert is not yet a kit
  // primitive; if/when it is, swap in here.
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
    // Clear stale error on re-expand — without this, a failed submit's alert
    // would still be in state and would re-render the moment the user
    // reopened the form, before they've made any new attempt.
    return (
      <Button
        onClick={() => {
          setError(null);
          setIsExpanded(true);
        }}
      >
        + Add Item
      </Button>
    );
  }

  return (
    // Original used `border-b p-6` on the header (vs Card's default `px-6 py-4`).
    // Override headerClassName to preserve the original padding so the migration
    // stays pixel-identical. tailwind-merge handles the `p-6` overriding the
    // default `px-6 py-4` from the cn() chain.
    <Card title="Add Inventory Item" headerClassName="p-6">
      {error && (
        <div role="alert" className="alert alert-error mb-4">
          <span>{error}</span>
        </div>
      )}
      <form ref={formRef} action={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field htmlFor="inventory-name" label="Item Name *" className="md:col-span-2">
            <Input id="inventory-name" type="text" name="name" required placeholder="e.g., 50ft Extension Cord" />
          </Field>

          <Field htmlFor="inventory-category" label="Category *">
            <Select id="inventory-category" name="category" required>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {categoryLabels[cat]}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor="inventory-location" label="Location *">
            <Select id="inventory-location" name="locationId" required>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor="inventory-qty-on-hand" label="Qty On Hand">
            <Input id="inventory-qty-on-hand" type="number" name="quantityOnHand" defaultValue="0" min="0" />
          </Field>

          <Field htmlFor="inventory-qty-needed" label="Qty Needed">
            <Input id="inventory-qty-needed" type="number" name="quantityNeeded" defaultValue="0" min="0" />
          </Field>

          <Field htmlFor="inventory-unit-cost" label="Unit Cost ($)">
            <Input id="inventory-unit-cost" type="number" name="unitCost" step="0.01" min="0" placeholder="0.00" />
          </Field>

          <Field htmlFor="inventory-purchase-url" label="Purchase URL" className="md:col-span-2">
            <Input id="inventory-purchase-url" type="url" name="purchaseUrl" placeholder="https://amazon.com/..." />
          </Field>

          {/* Checkbox kept inline — Field+Checkbox is a future molecule
              (the layout differs from a labeled input enough that wedging
              it into Field would distort the API). Same convention used
              in /admin/settings/dates. */}
          <fieldset className="fieldset">
            <label className="fieldset-legend flex cursor-pointer items-center gap-2">
              <input type="checkbox" name="needToPurchase" className="checkbox checkbox-warning" />
              <span>Need to Purchase</span>
            </label>
          </fieldset>
        </div>

        <Field htmlFor="inventory-description" label="Description">
          <Input id="inventory-description" type="text" name="description" placeholder="Brief description..." />
        </Field>

        {/* Field accepts any ReactNode children — a <textarea> works in place
            of <Input>. A dedicated Textarea primitive is a follow-up if more
            forms need it; for now the textarea keeps its DaisyUI classes
            inline since Field doesn't paint the input itself. */}
        <Field htmlFor="inventory-notes" label="Notes">
          <textarea
            id="inventory-notes"
            name="notes"
            placeholder="Additional notes..."
            className="textarea textarea-bordered w-full bg-base-200"
            rows={2}
          />
        </Field>

        <div className="flex gap-2">
          <Button type="submit" loading={isPending} loadingLabel="Adding...">
            Add Item
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError(null);
              setIsExpanded(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
