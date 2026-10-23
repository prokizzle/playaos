"use client";

import type { JSX } from "react";
import { useMemo, useState, useTransition } from "react";

import type { PackingStatus } from "@/lib/contracts/packing-list";

import { AddCustomShoppingItemForm, AddShoppingItemButton } from "./components/add-custom-shopping-item-form";
import { ShoppingEmptyState } from "./components/shopping-empty-state";
import { ShoppingItemsList } from "./components/shopping-items-list";
import { ShoppingProgressCard } from "./components/shopping-progress-card";
import { computeShoppingProgress, computeShoppingStats, sortShoppingItems } from "./shopping-list.selectors";
import { isItemAcquired } from "./shopping-list.utils";
import type { ShoppingCategory } from "./types/shopping-category";
import type { ShoppingListActions } from "./types/shopping-list-actions";
import type { ShoppingListItem } from "./types/shopping-list-item";

export type { ShoppingListActions } from "./types/shopping-list-actions";

interface ShoppingListProps {
  categories: ShoppingCategory[];
  items: ShoppingListItem[];
  actions: ShoppingListActions;
}

export function ShoppingList({ categories, items, actions }: ShoppingListProps): JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [checkedItems, setCheckedItems] = useState<Set<string>>(new Set());
  const [uncheckedItems, setUncheckedItems] = useState<Set<string>>(new Set());
  const [showAddForm, setShowAddForm] = useState(false);
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);

  const stats = useMemo(
    () => computeShoppingStats(items, checkedItems, uncheckedItems),
    [items, checkedItems, uncheckedItems],
  );
  const progress = useMemo(
    () => computeShoppingProgress(stats.acquiredCount, stats.totalCount),
    [stats.acquiredCount, stats.totalCount],
  );
  const sortedItems = useMemo(
    () => sortShoppingItems(items, checkedItems, uncheckedItems),
    [items, checkedItems, uncheckedItems],
  );

  function handleCheck(itemId: string, isCustom: boolean, currentStatus: string): void {
    const isCurrentlyAcquired = isItemAcquired(
      { id: itemId, status: currentStatus } as ShoppingListItem,
      checkedItems,
      uncheckedItems,
    );
    const newStatus: PackingStatus = isCurrentlyAcquired ? "need" : "have";

    if (!isCurrentlyAcquired) {
      setCheckedItems((previous) => new Set(previous).add(itemId));
      setUncheckedItems((previous) => {
        const next = new Set(previous);
        next.delete(itemId);
        return next;
      });
    } else {
      setCheckedItems((previous) => {
        const next = new Set(previous);
        next.delete(itemId);
        return next;
      });
      if (currentStatus === "have") {
        setUncheckedItems((previous) => new Set(previous).add(itemId));
      }
    }

    startTransition(async () => {
      await actions.updateItemStatus(itemId, newStatus, isCustom);
    });
  }

  function handleAddCustomItem(formData: FormData): void {
    startTransition(async () => {
      await actions.addCustomItem(formData);
      setShowAddForm(false);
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

  if (items.length === 0) {
    return <ShoppingEmptyState />;
  }

  return (
    <div className="space-y-6">
      <ShoppingProgressCard stats={stats} progress={progress} />

      {showAddForm ? (
        <AddCustomShoppingItemForm
          categories={categories}
          isPending={isPending}
          onSubmit={handleAddCustomItem}
          onCancel={() => setShowAddForm(false)}
        />
      ) : (
        <AddShoppingItemButton onClick={() => setShowAddForm(true)} />
      )}

      <ShoppingItemsList
        items={sortedItems}
        checkedItems={checkedItems}
        uncheckedItems={uncheckedItems}
        expandedNoteId={expandedNoteId}
        isPending={isPending}
        onToggleChecked={handleCheck}
        onToggleNote={handleToggleNote}
        onDeleteCustomItem={handleDeleteCustomItem}
      />
    </div>
  );
}
