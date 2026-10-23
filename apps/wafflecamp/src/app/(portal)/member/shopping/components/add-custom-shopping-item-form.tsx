import type { JSX } from "react";

import { Plus } from "lucide-react";

import type { ShoppingCategory } from "../types/shopping-category";

interface AddCustomShoppingItemFormProps {
  categories: ShoppingCategory[];
  isPending: boolean;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
}

export function AddCustomShoppingItemForm({
  categories,
  isPending,
  onSubmit,
  onCancel,
}: AddCustomShoppingItemFormProps): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <form action={onSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              name="name"
              placeholder="Item name *"
              required
              className="input input-bordered input-sm"
            />
            <select name="priority" defaultValue="nice" className="select select-bordered select-sm">
              <option value="must">Must have</option>
              <option value="nice">Nice to have</option>
              <option value="optional">Optional</option>
            </select>
            <select name="categoryId" className="select select-bordered select-sm">
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
              Add
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddShoppingItemButton({ onClick }: { onClick: () => void }): JSX.Element {
  return (
    <button type="button" className="btn btn-outline btn-sm" onClick={onClick}>
      <Plus className="h-4 w-4" />
      Add Item
    </button>
  );
}
