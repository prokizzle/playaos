"use client";

import { useState, useTransition } from "react";

import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { Result } from "@/lib/errors/result";

export interface ChecklistActions {
  toggleChecklistItem: (itemId: string, completed: boolean) => Promise<Result<void>>;
  toggleCustomChecklistItem: (itemId: string, completed: boolean) => Promise<Result<void>>;
  addCustomChecklistItem: (formData: FormData) => Promise<Result<void>>;
  deleteCustomChecklistItem: (itemId: string) => Promise<Result<void>>;
}

interface Category {
  id: string;
  name: string;
}

interface ChecklistItem {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  priority: string | null;
  first_timer_only: boolean;
  completed: boolean;
  isCustom: boolean;
}

interface ChecklistProps {
  categories: Category[];
  items: ChecklistItem[];
  actions: ChecklistActions;
}

const PRIORITY_COLORS: Record<string, string> = {
  must: "badge-error",
  nice: "badge-warning",
  optional: "badge-ghost",
};

export function Checklist({ categories, items, actions }: ChecklistProps) {
  const [isPending, startTransition] = useTransition();
  const [pendingItems, setPendingItems] = useState<Set<string>>(new Set());
  const [expandedNotes, setExpandedNotes] = useState<Set<string>>(new Set());
  const [showAddForm, setShowAddForm] = useState<string | null>(null);
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());

  function toggleNotes(itemId: string) {
    setExpandedNotes((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function toggleCategory(categoryId: string) {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  }

  async function handleToggle(itemId: string, completed: boolean, isCustom: boolean) {
    setPendingItems((prev) => new Set(prev).add(itemId));
    startTransition(async () => {
      const result = isCustom
        ? await actions.toggleCustomChecklistItem(itemId, completed)
        : await actions.toggleChecklistItem(itemId, completed);
      if (!result.success) toast.error(result.error);
      setPendingItems((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    });
  }

  async function handleAddCustomItem(formData: FormData) {
    startTransition(async () => {
      const result = await actions.addCustomChecklistItem(formData);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setShowAddForm(null);
    });
  }

  async function handleDeleteCustomItem(itemId: string) {
    if (!confirm("Delete this item?")) return;
    startTransition(async () => {
      const result = await actions.deleteCustomChecklistItem(itemId);
      if (!result.success) toast.error(result.error);
    });
  }

  const itemsByCategory = categories.map((cat) => {
    const catItems = items
      .filter((item) => item.category_id === cat.id)
      .sort((a, b) => {
        // Uncompleted first, then by custom flag (template first), then by priority
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (a.isCustom !== b.isCustom) return a.isCustom ? 1 : -1;
        const priorityOrder: Record<string, number> = { must: 0, nice: 1, optional: 2, na: 3 };
        return (priorityOrder[a.priority ?? "nice"] ?? 1) - (priorityOrder[b.priority ?? "nice"] ?? 1);
      });
    const completedCount = catItems.filter((i) => i.completed).length;
    return { ...cat, items: catItems, completedCount, totalCount: catItems.length };
  });

  const totalItems = items.length;
  const totalCompleted = items.filter((i) => i.completed).length;
  const overallProgress = totalItems > 0 ? Math.round((totalCompleted / totalItems) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Overall Progress */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title">Progress</h2>
            <span className="font-bold text-2xl">
              {totalCompleted}/{totalItems}
            </span>
          </div>
          <progress className="progress progress-primary w-full" value={overallProgress} max="100" />
        </div>
      </div>

      {/* Categories */}
      {itemsByCategory.map((category) => {
        const isCollapsed = collapsedCategories.has(category.id);
        return (
          <div key={category.id} className="card bg-base-100 shadow">
            <div className="card-body">
              {/* Category Header */}
              <div className="flex items-center justify-between">
                <button type="button" className="flex items-center gap-2" onClick={() => toggleCategory(category.id)}>
                  {isCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                  <h3 className="card-title">{category.name}</h3>
                  <span className="text-base-content/60 text-sm">
                    {category.completedCount}/{category.totalCount}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowAddForm(showAddForm === category.id ? null : category.id)}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </div>

              {/* Category Progress Bar */}
              <progress
                className="progress progress-primary w-full"
                value={category.totalCount > 0 ? (category.completedCount / category.totalCount) * 100 : 0}
                max="100"
              />

              {/* Add Custom Item Form */}
              {showAddForm === category.id && (
                <form action={handleAddCustomItem} className="rounded border bg-base-200 p-3">
                  <input type="hidden" name="categoryId" value={category.id} />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      name="name"
                      placeholder="New item..."
                      required
                      className="input input-bordered input-sm flex-1"
                    />
                    <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                      Add
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddForm(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Items */}
              {!isCollapsed && (
                <div className="space-y-1">
                  {category.items.map((item) => (
                    <div key={item.id}>
                      <div className="flex items-start gap-3 rounded px-2 py-1.5 hover:bg-base-200">
                        {/* Checkbox */}
                        <input
                          type="checkbox"
                          checked={item.completed}
                          onChange={() => handleToggle(item.id, !item.completed, item.isCustom)}
                          disabled={pendingItems.has(item.id)}
                          className="checkbox checkbox-sm mt-0.5"
                        />

                        {/* Item Content */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className={item.completed ? "text-base-content/40 line-through" : ""}>
                              {item.name}
                            </span>
                            {item.priority && item.priority !== "na" && (
                              <span className={`badge badge-xs ${PRIORITY_COLORS[item.priority] ?? "badge-ghost"}`}>
                                {item.priority}
                              </span>
                            )}
                            {item.first_timer_only && <span className="badge badge-xs badge-info">First Timer</span>}
                            {item.notes && (
                              <button
                                type="button"
                                className="text-base-content/40 text-xs hover:text-base-content"
                                onClick={() => toggleNotes(item.id)}
                              >
                                {expandedNotes.has(item.id) ? "hide" : "info"}
                              </button>
                            )}
                          </div>
                          {expandedNotes.has(item.id) && item.notes && (
                            <p className="mt-1 text-base-content/60 text-xs">{item.notes}</p>
                          )}
                        </div>

                        {/* Delete for custom items */}
                        {item.isCustom && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs text-error"
                            onClick={() => handleDeleteCustomItem(item.id)}
                            title="Delete"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
