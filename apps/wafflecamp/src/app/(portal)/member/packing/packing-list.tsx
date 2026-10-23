"use client";

import type { JSX } from "react";
import { useMemo, useState, useTransition } from "react";

import type { PackingStatus } from "@/lib/contracts/packing-list";

import { PackingCategorySection } from "./components/packing-category-section";
import { PackingExternalResourceLink } from "./components/packing-external-resource-link";
import { PackingProgressCard } from "./components/packing-progress-card";
import { PackingStatusFilter } from "./components/packing-status-filter";
import {
  computePackingProgress,
  computePackingStats,
  filterItemsByStatus,
  groupItemsByCategory,
} from "./packing-list.selectors";
import type { PackingCategory } from "./types/packing-category";
import type { PackingListActions } from "./types/packing-list-actions";
import type { PackingListItem } from "./types/packing-list-item";

export type { PackingListActions } from "./types/packing-list-actions";

interface PackingListProps {
  canSetReview?: boolean;
  categories: PackingCategory[];
  items: PackingListItem[];
  actions: PackingListActions;
}

export function PackingList({ categories, items, actions, canSetReview = true }: PackingListProps): JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [statusFilter, setStatusFilter] = useState<PackingStatus | "all">("all");
  const [showAddFormCategoryId, setShowAddFormCategoryId] = useState<string | null>(null);
  const [pendingItems, setPendingItems] = useState<Set<string>>(new Set());
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);

  const stats = useMemo(() => computePackingStats(items), [items]);
  const progress = useMemo(() => computePackingProgress(stats), [stats]);
  const filteredItems = useMemo(() => filterItemsByStatus(items, statusFilter), [items, statusFilter]);
  const itemsByCategory = useMemo(
    () => groupItemsByCategory(categories, filteredItems).filter((category) => category.items.length > 0),
    [categories, filteredItems],
  );

  function handleStatusChange(itemId: string, status: PackingStatus, isCustom: boolean): void {
    setPendingItems((previous) => new Set(previous).add(itemId));
    startTransition(async () => {
      await actions.updateItemStatus(itemId, status, isCustom);
      setPendingItems((previous) => {
        const next = new Set(previous);
        next.delete(itemId);
        return next;
      });
    });
  }

  function handleAddCustomItem(formData: FormData): void {
    startTransition(async () => {
      await actions.addCustomItem(formData);
      setShowAddFormCategoryId(null);
    });
  }

  function handleDeleteCustomItem(itemId: string): void {
    if (!confirm("Delete this custom item?")) {
      return;
    }

    startTransition(async () => {
      await actions.deleteCustomItem(itemId);
    });
  }

  function handleToggleNote(itemId: string): void {
    setExpandedNoteId((current) => (current === itemId ? null : itemId));
  }

  function handleStatusFilterChange(value: PackingStatus | "all"): void {
    setStatusFilter(value);
    setExpandedNoteId(null);
  }

  return (
    <div className="space-y-6">
      <PackingProgressCard progress={progress} stats={stats} />

      <PackingStatusFilter
        value={statusFilter}
        needCount={stats.need}
        nopeCount={stats.nope}
        onChange={handleStatusFilterChange}
      />

      {itemsByCategory.map((category) => (
        <PackingCategorySection
          canSetReview={canSetReview}
          key={category.id}
          category={category}
          showAddForm={showAddFormCategoryId === category.id}
          isPending={isPending}
          expandedNoteId={expandedNoteId}
          pendingItemIds={pendingItems}
          onToggleAddForm={() => setShowAddFormCategoryId((current) => (current === category.id ? null : category.id))}
          onAddCustomItem={handleAddCustomItem}
          onToggleNote={handleToggleNote}
          onStatusChange={handleStatusChange}
          onDeleteCustomItem={handleDeleteCustomItem}
        />
      ))}

      <PackingExternalResourceLink />
    </div>
  );
}
