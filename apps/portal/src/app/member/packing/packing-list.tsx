"use client";

import { useState, useTransition } from "react";

import { Button, type ButtonVariant } from "@playaos/ui-kit";
import { Check, ExternalLink, Plus, Trash2 } from "lucide-react";

import { addCustomItem, deleteCustomItem, type PackingStatus, updateItemStatus } from "./actions";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface PackingItem {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
  status: string;
  isCustom: boolean;
}

interface PackingListProps {
  categories: Category[];
  items: PackingItem[];
}

const STATUS_OPTIONS: { value: PackingStatus; label: string; variant: ButtonVariant }[] = [
  { value: "review", label: "Review", variant: "ghost" },
  { value: "camp_has", label: "Camp Has", variant: "info" },
  { value: "have", label: "Have", variant: "success" },
  { value: "need", label: "Need", variant: "warning" },
  { value: "packed", label: "Packed", variant: "primary" },
];

const PRIORITY_LABELS: Record<string, { label: string; class: string }> = {
  must: { label: "Must", class: "badge-error" },
  nice: { label: "Nice", class: "badge-warning" },
  optional: { label: "Optional", class: "badge-ghost" },
  na: { label: "N/A", class: "badge-ghost" },
};

export function PackingList({ categories, items }: PackingListProps) {
  const [isPending, startTransition] = useTransition();
  const [statusFilter, setStatusFilter] = useState<PackingStatus | "all">("all");
  const [showAddForm, setShowAddForm] = useState<string | null>(null);
  const [pendingItems, setPendingItems] = useState<Set<string>>(new Set());

  // Calculate stats
  const stats = {
    total: items.length,
    review: items.filter((i) => i.status === "review").length,
    campHas: items.filter((i) => i.status === "camp_has").length,
    have: items.filter((i) => i.status === "have").length,
    need: items.filter((i) => i.status === "need").length,
    packed: items.filter((i) => i.status === "packed").length,
  };

  const progress = stats.total > 0 ? Math.round(((stats.packed + stats.have + stats.campHas) / stats.total) * 100) : 0;

  async function handleStatusChange(itemId: string, status: PackingStatus, isCustom: boolean) {
    setPendingItems((prev) => new Set(prev).add(itemId));
    startTransition(async () => {
      await updateItemStatus(itemId, status, isCustom);
      setPendingItems((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    });
  }

  async function handleAddCustomItem(formData: FormData) {
    startTransition(async () => {
      await addCustomItem(formData);
      setShowAddForm(null);
    });
  }

  async function handleDeleteCustomItem(itemId: string) {
    if (!confirm("Delete this custom item?")) return;
    startTransition(async () => {
      await deleteCustomItem(itemId);
    });
  }

  // Filter items based on status
  const filteredItems = statusFilter === "all" ? items : items.filter((i) => i.status === statusFilter);

  // Group items by category
  const itemsByCategory = categories.map((cat) => ({
    ...cat,
    items: filteredItems.filter((item) => item.category_id === cat.id).sort((a, b) => a.sort_order - b.sort_order),
  }));

  return (
    <div className="space-y-6">
      {/* Progress & Stats */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title">Progress</h2>
            <span className="font-bold text-2xl">{progress}%</span>
          </div>
          <progress className="progress progress-primary w-full" value={progress} max="100" />
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            <span className="badge badge-ghost">{stats.review} to review</span>
            <span className="badge badge-info">{stats.campHas} camp has</span>
            <span className="badge badge-success">{stats.have} have</span>
            <span className="badge badge-warning">{stats.need} need</span>
            <span className="badge badge-primary">{stats.packed} packed</span>
          </div>
        </div>
      </div>

      {/* Status Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="select select-bordered select-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as PackingStatus | "all")}
        >
          <option value="all">All statuses</option>
          <option value="review">Review</option>
          <option value="camp_has">Camp Has</option>
          <option value="have">Have</option>
          <option value="need">Need ({stats.need})</option>
          <option value="packed">Packed</option>
        </select>
      </div>

      {/* Category View */}
      {itemsByCategory
        .filter((cat) => cat.items.length > 0)
        .map((category) => (
          <div key={category.id} className="card bg-base-100 shadow-sm">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <h3 className="card-title">{category.name}</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAddForm(showAddForm === category.id ? null : category.id)}
                >
                  <Plus className="h-4 w-4" />
                  Add Item
                </Button>
              </div>

              {/* Add Custom Item Form */}
              {showAddForm === category.id && (
                <form action={handleAddCustomItem} className="mb-4 rounded border bg-base-200 p-3">
                  <input type="hidden" name="categoryId" value={category.id} />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      name="name"
                      placeholder="Item name *"
                      required
                      className="input input-bordered input-sm"
                    />
                    <select name="priority" className="select select-bordered select-sm">
                      <option value="must">Must have</option>
                      <option value="nice" selected>
                        Nice to have
                      </option>
                      <option value="optional">Optional</option>
                    </select>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button type="submit" variant="primary" size="sm" disabled={isPending}>
                      Add
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowAddForm(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              {/* Items Table */}
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Priority</th>
                      <th>Notes</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {category.items.map((item) => (
                      <tr key={item.id} className={item.status === "packed" ? "opacity-60" : ""}>
                        <td>
                          <div className="flex items-center gap-2">
                            {item.status === "packed" && <Check className="h-4 w-4 text-success" />}
                            <span className={item.status === "packed" ? "line-through" : ""}>{item.name}</span>
                            {item.isCustom && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="text-error"
                                onClick={() => handleDeleteCustomItem(item.id)}
                                aria-label="Delete custom item"
                                title="Delete custom item"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            )}
                          </div>
                        </td>
                        <td>
                          {item.priority && (
                            <span
                              className={`badge badge-sm ${PRIORITY_LABELS[item.priority]?.class || "badge-ghost"}`}
                            >
                              {PRIORITY_LABELS[item.priority]?.label || item.priority}
                            </span>
                          )}
                        </td>
                        <td className="max-w-[200px] truncate text-base-content/70 text-xs">{item.notes || "-"}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {STATUS_OPTIONS.map((opt) => (
                              <Button
                                key={opt.value}
                                type="button"
                                variant={item.status === opt.value ? opt.variant : "ghost"}
                                size="xs"
                                onClick={() => handleStatusChange(item.id, opt.value, item.isCustom)}
                                disabled={pendingItems.has(item.id)}
                              >
                                {opt.label}
                              </Button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ))}

      {/* External Resource Link */}
      <div className="text-center">
        <a
          href="https://docs.google.com/spreadsheets/u/0/d/1t2KvCRFsTvoLiFeo9ewsCgPUFzfgo0Re3AgDq05AdlU/pub"
          target="_blank"
          rel="noopener noreferrer"
          className="link link-primary inline-flex items-center gap-1 text-sm"
        >
          <ExternalLink className="h-4 w-4" />
          View full Burning Man packing spreadsheet
        </a>
      </div>
    </div>
  );
}
