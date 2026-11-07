"use client";

import { useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button, type ButtonVariant } from "@playaos/ui-kit";
import { Check, ExternalLink, Plus, Trash2 } from "lucide-react";

import type { PackingStatus } from "./actions";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface PackingItem {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  memberNotes: string | null;
  sort_order: number;
  status: string;
  isCustom: boolean;
}

/** Server actions wired by the page; `updateItemStatus` arrives already bound to the rendered scope token. */
export interface PackingListActions {
  updateItemStatus: (slug: string, status: PackingStatus) => Promise<Result<void>>;
  addCustomItem: (formData: FormData) => Promise<Result<void>>;
  deleteCustomItem: (slug: string) => Promise<Result<void>>;
}

interface PackingListProps {
  actions: PackingListActions;
  categories: Category[];
  items: PackingItem[];
}

const STATUS_OPTIONS: { value: PackingStatus; label: string; variant: ButtonVariant }[] = [
  { value: "have", label: "Have it", variant: "success" },
  { value: "need", label: "Need", variant: "warning" },
  { value: "camp_has", label: "Camp has", variant: "info" },
  { value: "nope", label: "Not bringing", variant: "ghost" },
  { value: "packed", label: "Packed", variant: "primary" },
];

export function PackingList({ actions, categories, items }: PackingListProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<PackingStatus | "all">("all");
  const [showAddForm, setShowAddForm] = useState<string | null>(null);
  const [pendingItems, setPendingItems] = useState<Set<string>>(new Set());

  // Calculate stats
  const stats = {
    total: items.length,
    have: items.filter((i) => i.status === "have").length,
    need: items.filter((i) => i.status === "need").length,
    camp_has: items.filter((i) => i.status === "camp_has").length,
    nope: items.filter((i) => i.status === "nope").length,
    packed: items.filter((i) => i.status === "packed").length,
  };

  // Progress denominator excludes opt-outs (nope). Numerator counts ready items:
  // packed, have, and camp_has (camp provides it).
  const bringingTotal = stats.total - stats.nope;
  const progress =
    bringingTotal > 0 ? Math.round(((stats.packed + stats.have + stats.camp_has) / bringingTotal) * 100) : 0;

  async function handleStatusChange(itemId: string, status: PackingStatus) {
    setPendingItems((prev) => new Set(prev).add(itemId));
    setError(null);
    startTransition(async () => {
      const result = await actions.updateItemStatus(itemId, status);
      if (!result.success) setError(result.error);
      setPendingItems((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    });
  }

  async function handleAddCustomItem(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await actions.addCustomItem(formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setShowAddForm(null);
    });
  }

  async function handleDeleteCustomItem(itemId: string) {
    if (!confirm("Delete this custom item?")) return;
    setError(null);
    startTransition(async () => {
      const result = await actions.deleteCustomItem(itemId);
      if (!result.success) setError(result.error);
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
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}

      {/* Progress & Stats */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title">Progress</h2>
            <span className="font-bold text-2xl">{progress}%</span>
          </div>
          <progress className="progress progress-primary w-full" value={progress} max="100" />
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            <span className="badge badge-success">{stats.have} have</span>
            <span className="badge badge-warning">{stats.need} need</span>
            <span className="badge badge-info">{stats.camp_has} camp has</span>
            <span className="badge badge-ghost">{stats.nope} not bringing</span>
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
          <option value="have">Have it</option>
          <option value="need">Need ({stats.need})</option>
          <option value="camp_has">Camp has</option>
          <option value="nope">Not bringing</option>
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
                  <input type="hidden" name="category" value={category.name} />
                  <div className="grid grid-cols-1 gap-2">
                    <input
                      type="text"
                      name="name"
                      placeholder="Item name *"
                      required
                      className="input input-bordered input-sm"
                    />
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

              {/* Items as card rows */}
              <div className="divide-y divide-base-200">
                {category.items.map((item) => (
                  <div key={item.id} className={`py-3 first:pt-1 ${item.status === "packed" ? "opacity-60" : ""}`}>
                    {/* Name row */}
                    <div className="flex min-w-0 items-center gap-2">
                      {item.status === "packed" && <Check className="h-4 w-4 shrink-0 text-success" />}
                      <span
                        className={`min-w-0 flex-1 break-words font-medium text-sm leading-snug ${item.status === "packed" ? "line-through" : ""}`}
                      >
                        {item.name}
                      </span>
                      {item.isCustom && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="shrink-0 text-error"
                          onClick={() => handleDeleteCustomItem(item.id)}
                          aria-label="Delete custom item"
                          title="Delete custom item"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>

                    {/* Notes */}
                    {item.notes && (
                      <p className="mt-1 line-clamp-2 text-base-content/60 text-xs leading-relaxed">{item.notes}</p>
                    )}
                    {item.memberNotes && (
                      <p className="mt-1 line-clamp-2 text-base-content/50 text-xs italic leading-relaxed">
                        {item.memberNotes}
                      </p>
                    )}

                    {/* Status buttons — full row width */}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {STATUS_OPTIONS.map((opt) => (
                        <Button
                          key={opt.value}
                          type="button"
                          variant={item.status === opt.value ? opt.variant : "ghost"}
                          size="xs"
                          aria-pressed={item.status === opt.value}
                          onClick={() => handleStatusChange(item.id, opt.value)}
                          disabled={pendingItems.has(item.id)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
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
