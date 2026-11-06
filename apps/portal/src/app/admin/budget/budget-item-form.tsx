"use client";

import { useState } from "react";

import { Button, Card, Field, Input, Select, Textarea } from "@playaos/ui-kit";

interface Vendor {
  id: string;
  name: string;
}

interface BudgetItemFormProps {
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  vendors: Vendor[];
  /** The rendered event scope (ADR-132); the action re-authorizes it instead of reading the cookie. */
  scopeToken: string;
  // Stays `Promise<void>` — server action swallows errors via logError; the
  // form has no inline error UX today and a refactor to surface them is
  // out of scope for this kit migration.
  createAction: (formData: FormData) => Promise<void>;
}

export function BudgetItemForm({ categories, categoryLabels, vendors, scopeToken, createAction }: BudgetItemFormProps) {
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
    return <Button onClick={() => setIsExpanded(true)}>+ Add Budget Item</Button>;
  }

  return (
    <Card title="Add Budget Item" headerVariant="uniform">
      <form action={handleSubmit} className="space-y-4">
        <input type="hidden" name="scope" value={scopeToken} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field htmlFor="budget-category" label="Category *">
            <Select id="budget-category" name="category" required>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {categoryLabels[cat]}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor="budget-description" label="Description *">
            <Input
              id="budget-description"
              type="text"
              name="description"
              required
              placeholder="e.g., Generator rental, Porta potties"
            />
          </Field>

          <Field htmlFor="budget-estimated-amount" label="Estimated Amount *">
            <Input
              id="budget-estimated-amount"
              type="number"
              name="estimatedAmount"
              required
              min="0"
              step="0.01"
              placeholder="0.00"
            />
          </Field>

          <Field htmlFor="budget-actual-amount" label="Actual Amount">
            <Input
              id="budget-actual-amount"
              type="number"
              name="actualAmount"
              min="0"
              step="0.01"
              placeholder="Leave blank if not yet spent"
            />
          </Field>

          <Field htmlFor="budget-vendor" label="Linked Vendor">
            <Select id="budget-vendor" name="vendorId">
              <option value="">No vendor</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field htmlFor="budget-notes" label="Notes">
          <Textarea id="budget-notes" name="notes" placeholder="Additional notes..." rows={2} />
        </Field>

        <div className="flex gap-2">
          <Button type="submit" loading={isPending} loadingLabel="Adding...">
            Add Item
          </Button>
          <Button type="button" variant="ghost" onClick={() => setIsExpanded(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
