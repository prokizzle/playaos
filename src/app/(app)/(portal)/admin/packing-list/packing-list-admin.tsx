"use client";

import { useState, useTransition } from "react";

import { Pencil, Plus, Trash2 } from "lucide-react";

import { createCategory, createItem, deleteCategory, deleteItem, updateCategory, updateItem } from "./actions";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
  usage_count: number;
}

interface PackingListAdminProps {
  categories: Category[];
  items: Item[];
}

const PRIORITY_OPTIONS = [
  { value: "must", label: "Must Have" },
  { value: "nice", label: "Nice to Have" },
  { value: "optional", label: "Optional" },
  { value: "na", label: "N/A" },
];

export function PackingListAdmin({ categories, items }: PackingListAdminProps) {
  const [isPending, startTransition] = useTransition();
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [showItemForm, setShowItemForm] = useState<string | null>(null); // category id
  const [editingItem, setEditingItem] = useState<Item | null>(null);

  // Server actions return `Result<T>` via withErrorHandling. Surface failures
  // to the user and only close the form on success — otherwise validation /
  // conflict errors are silently swallowed and forms close prematurely.
  function reportError(action: string, error: unknown) {
    const msg = error instanceof Error ? error.message : String(error ?? "Unknown error");
    alert(`${action} failed: ${msg}`);
  }

  async function handleCreateCategory(formData: FormData) {
    startTransition(async () => {
      const result = await createCategory(formData);
      if (!result.success) {
        reportError("Create category", result.error);
        return;
      }
      setShowCategoryForm(false);
    });
  }

  async function handleUpdateCategory(formData: FormData) {
    startTransition(async () => {
      const result = await updateCategory(formData);
      if (!result.success) {
        reportError("Update category", result.error);
        return;
      }
      setEditingCategory(null);
    });
  }

  async function handleDeleteCategory(categoryId: string) {
    const itemCount = items.filter((i) => i.category_id === categoryId).length;
    if (itemCount > 0) {
      alert(`Cannot delete category with ${itemCount} items. Delete items first.`);
      return;
    }
    if (!confirm("Delete this category?")) return;
    startTransition(async () => {
      const result = await deleteCategory(categoryId);
      if (!result.success) reportError("Delete category", result.error);
    });
  }

  async function handleCreateItem(formData: FormData) {
    startTransition(async () => {
      const result = await createItem(formData);
      if (!result.success) {
        reportError("Create item", result.error);
        return;
      }
      setShowItemForm(null);
    });
  }

  async function handleUpdateItem(formData: FormData) {
    startTransition(async () => {
      const result = await updateItem(formData);
      if (!result.success) {
        reportError("Update item", result.error);
        return;
      }
      setEditingItem(null);
    });
  }

  async function handleDeleteItem(itemId: string, usageCount: number) {
    if (usageCount > 0) {
      if (!confirm(`This item is being tracked by ${usageCount} members. Delete anyway?`)) return;
    } else {
      if (!confirm("Delete this item?")) return;
    }
    startTransition(async () => {
      const result = await deleteItem(itemId);
      if (!result.success) reportError("Delete item", result.error);
    });
  }

  // Group items by category
  const itemsByCategory = categories.map((cat) => ({
    ...cat,
    items: items.filter((item) => item.category_id === cat.id).sort((a, b) => a.sort_order - b.sort_order),
  }));

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{categories.length}</div>
            <div className="text-base-content/60 text-sm">Categories</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{items.length}</div>
            <div className="text-base-content/60 text-sm">Items</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{items.filter((i) => i.priority === "must").length}</div>
            <div className="text-base-content/60 text-sm">Must-Have Items</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{items.reduce((sum, i) => sum + i.usage_count, 0)}</div>
            <div className="text-base-content/60 text-sm">Total Item Trackings</div>
          </div>
        </div>
      </div>

      {/* Add Category Button */}
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={() => setShowCategoryForm(true)}>
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </div>

      {/* Add Category Form */}
      {showCategoryForm && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h3 className="card-title">Add Category</h3>
            <form action={handleCreateCategory} className="flex gap-4">
              <input
                type="text"
                name="name"
                placeholder="Category name"
                required
                className="input input-bordered flex-1 bg-base-200"
              />
              <input
                type="number"
                name="sortOrder"
                placeholder="Sort order"
                defaultValue={categories.length + 1}
                className="input input-bordered w-24 bg-base-200"
              />
              <button type="submit" className="btn btn-primary" disabled={isPending}>
                Add
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setShowCategoryForm(false)}>
                Cancel
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Categories and Items */}
      {itemsByCategory.map((category) => (
        <div key={category.id} className="card bg-base-100 shadow">
          <div className="card-body">
            {/* Category Header */}
            {editingCategory?.id === category.id ? (
              <form action={handleUpdateCategory} className="flex items-center gap-4">
                <input type="hidden" name="id" value={category.id} />
                <input
                  type="text"
                  name="name"
                  defaultValue={category.name}
                  required
                  className="input input-bordered flex-1 bg-base-200"
                />
                <input
                  type="number"
                  name="sortOrder"
                  defaultValue={category.sort_order}
                  className="input input-bordered w-24 bg-base-200"
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                  Save
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingCategory(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center justify-between">
                <h3 className="card-title">
                  {category.name}
                  <span className="badge badge-ghost">{category.items.length} items</span>
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowItemForm(showItemForm === category.id ? null : category.id)}
                  >
                    <Plus className="h-4 w-4" />
                    Add Item
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${category.name}`}
                    title="Edit category"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditingCategory(category)}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${category.name}`}
                    title="Delete category"
                    className="btn btn-ghost btn-sm text-error"
                    onClick={() => handleDeleteCategory(category.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Add Item Form */}
            {showItemForm === category.id && (
              <form action={handleCreateItem} className="mt-4 rounded border bg-base-200 p-4">
                <input type="hidden" name="categoryId" value={category.id} />
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <input
                    type="text"
                    name="name"
                    placeholder="Item name *"
                    required
                    className="input input-bordered input-sm bg-base-200 md:col-span-2"
                  />
                  <select name="priority" defaultValue="nice" className="select select-bordered select-sm bg-base-200">
                    {PRIORITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    name="sortOrder"
                    placeholder="Sort"
                    defaultValue={category.items.length + 1}
                    className="input input-bordered input-sm w-full bg-base-200"
                  />
                </div>
                <div className="mt-2">
                  <input
                    type="text"
                    name="notes"
                    placeholder="Notes"
                    className="input input-bordered input-sm w-full bg-base-200"
                  />
                </div>
                <div className="mt-3 flex gap-2">
                  <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                    Add Item
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowItemForm(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Items Table */}
            {category.items.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Priority</th>
                      <th>Notes</th>
                      <th>Usage</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {category.items.map((item) =>
                      editingItem?.id === item.id ? (
                        <tr key={item.id}>
                          <td colSpan={5}>
                            <form action={handleUpdateItem} className="space-y-2">
                              <input type="hidden" name="id" value={item.id} />
                              <input type="hidden" name="categoryId" value={category.id} />
                              <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                                <input
                                  type="text"
                                  name="name"
                                  defaultValue={item.name}
                                  required
                                  className="input input-bordered input-sm bg-base-200 md:col-span-2"
                                />
                                <select
                                  name="priority"
                                  defaultValue={item.priority || "nice"}
                                  className="select select-bordered select-sm bg-base-200"
                                >
                                  {PRIORITY_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="number"
                                  name="sortOrder"
                                  defaultValue={item.sort_order}
                                  className="input input-bordered input-sm bg-base-200"
                                />
                              </div>
                              <input
                                type="text"
                                name="notes"
                                defaultValue={item.notes || ""}
                                placeholder="Notes"
                                className="input input-bordered input-sm w-full bg-base-200"
                              />
                              <div className="flex gap-2">
                                <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setEditingItem(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      ) : (
                        <tr key={item.id}>
                          <td className="font-medium">{item.name}</td>
                          <td>
                            {(() => {
                              // Normalize null priority to "nice" for badge rendering so
                              // we never render an empty badge.
                              const priority = item.priority ?? "nice";
                              const badgeClass =
                                priority === "must"
                                  ? "badge-error"
                                  : priority === "nice"
                                    ? "badge-warning"
                                    : "badge-ghost";
                              const label = PRIORITY_OPTIONS.find((o) => o.value === priority)?.label ?? priority;
                              return <span className={`badge badge-sm ${badgeClass}`}>{label}</span>;
                            })()}
                          </td>
                          <td className="max-w-[200px] truncate text-base-content/70 text-xs">{item.notes || "-"}</td>
                          <td>
                            <span className="badge badge-ghost badge-sm">{item.usage_count}</span>
                          </td>
                          <td>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                aria-label={`Edit ${item.name}`}
                                title="Edit item"
                                className="btn btn-ghost btn-xs"
                                onClick={() => setEditingItem(item)}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${item.name}`}
                                title="Delete item"
                                className="btn btn-ghost btn-xs text-error"
                                onClick={() => handleDeleteItem(item.id, item.usage_count)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {category.items.length === 0 && !showItemForm && (
              <p className="mt-2 text-base-content/60 text-sm">No items in this category yet.</p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
