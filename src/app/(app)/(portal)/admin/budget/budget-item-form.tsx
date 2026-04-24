"use client";

import { useState } from "react";

interface Vendor {
  id: string;
  name: string;
}

interface BudgetItemFormProps {
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  vendors: Vendor[];
  createAction: (formData: FormData) => Promise<void>;
}

export function BudgetItemForm({ categories, categoryLabels, vendors, createAction }: BudgetItemFormProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    try {
      await createAction(formData);
      setIsExpanded(false);
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setIsExpanded(true)}>
        + Add Budget Item
      </button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="border-base-300 border-b px-6 py-4">
        <h2 className="font-semibold text-lg">Add Budget Item</h2>
      </div>
      <div className="card-body">
        <form action={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="budget-category">
                Category *
              </label>
              <select
                id="budget-category"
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
              <label className="fieldset-legend" htmlFor="budget-description">
                Description *
              </label>
              <input
                id="budget-description"
                type="text"
                name="description"
                required
                placeholder="e.g., Generator rental, Porta potties"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="budget-estimated-amount">
                Estimated Amount *
              </label>
              <input
                id="budget-estimated-amount"
                type="number"
                name="estimatedAmount"
                required
                min="0"
                step="0.01"
                placeholder="0.00"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="budget-actual-amount">
                Actual Amount
              </label>
              <input
                id="budget-actual-amount"
                type="number"
                name="actualAmount"
                min="0"
                step="0.01"
                placeholder="Leave blank if not yet spent"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="budget-vendor">
                Linked Vendor
              </label>
              <select id="budget-vendor" name="vendorId" className="select select-bordered w-full bg-base-200">
                <option value="">No vendor</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </fieldset>
          </div>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="budget-notes">
              Notes
            </label>
            <textarea
              id="budget-notes"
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
