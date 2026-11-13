"use client";

import type { JSX } from "react";
import { useMemo, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { useShellHref } from "@/components/member/shell-scope";
import type { Result } from "@/lib/errors/result";

import type { PackTransportType } from "../actions";
import { AddItemsModal } from "../components/add-items-modal";
import { AssignedItemsSection } from "../components/assigned-items-section";
import { BinDetailHeader } from "../components/bin-detail-header";
import { buildItemAssignmentKey, filterPackableItemsBySearch } from "../pack-organizer.utils";
import type { PackBin } from "../types/pack-bin";
import type { PackableItem } from "../types/packable-item";

export interface BinDetailActions {
  updateBin: (binId: string, updates: { name?: string; transport_type?: PackTransportType }) => Promise<Result<void>>;
  deleteBin: (binId: string) => Promise<Result<void>>;
  assignItemToBin: (binId: string, itemId: string, isCustom: boolean) => Promise<Result<void>>;
  removeItemFromBin: (binId: string, itemId: string, isCustom: boolean) => Promise<Result<void>>;
}

interface BinDetailProps {
  bin: Pick<PackBin, "id" | "name" | "transport_type">;
  accountContainers?: boolean;
  assignedItems: PackableItem[];
  unassignedItems: PackableItem[];
  actions: BinDetailActions;
}

export function BinDetail({
  bin,
  assignedItems,
  unassignedItems,
  actions,
  accountContainers = false,
}: BinDetailProps): JSX.Element {
  const router = useRouter();
  const shellHref = useShellHref();
  const [isPending, startTransition] = useTransition();
  const [showAddModal, setShowAddModal] = useState(false);
  const [addSearch, setAddSearch] = useState("");
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const filteredUnassigned = useMemo(
    () => filterPackableItemsBySearch(unassignedItems, addSearch),
    [unassignedItems, addSearch],
  );

  function handleDelete() {
    const message = accountContainers
      ? `Delete "${bin.name}" from every year? All its item assignments will become unassigned.`
      : `Delete "${bin.name}"? Items will become unassigned.`;
    if (!confirm(message)) return;
    startTransition(async () => {
      const result = await actions.deleteBin(bin.id);
      if (!result.success) setError(result.error ?? "Failed to delete bin");
      else router.push(shellHref("/member/pack-organizer")); // stays in the shown event (#2522 review)
    });
  }

  function handleRemove(itemId: string, isCustom: boolean, itemName: string) {
    if (!confirm(`Remove "${itemName}" from ${bin.name}?`)) return;
    startTransition(async () => {
      const result = await actions.removeItemFromBin(bin.id, itemId, isCustom);
      if (!result.success) setError(result.error ?? "Failed to remove item");
      else setError(null);
    });
  }

  async function handleAddSelected() {
    const itemsToAdd = unassignedItems.filter((item) =>
      selectedItems.has(buildItemAssignmentKey(item.isCustom, item.id)),
    );
    const errors: string[] = [];
    for (const item of itemsToAdd) {
      const result = await actions.assignItemToBin(bin.id, item.id, item.isCustom);
      if (!result.success) errors.push(result.error ?? `${item.name}: unknown error`);
    }
    if (errors.length > 0) {
      setError(`Failed to add ${errors.length} item(s): ${errors.join(", ")}`);
      return;
    }
    setError(null);
    setSelectedItems(new Set());
    setShowAddModal(false);
  }

  function toggleItem(key: string) {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function closeAddModal() {
    setShowAddModal(false);
    setSelectedItems(new Set());
  }

  function openAddModal() {
    setShowAddModal(true);
    setError(null);
  }

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      <BinDetailHeader
        accountContainers={accountContainers}
        transportType={bin.transport_type}
        assignedItemCount={assignedItems.length}
        isPending={isPending}
        onDelete={handleDelete}
      />

      <AssignedItemsSection
        assignedItems={assignedItems}
        isPending={isPending}
        canAddItems={unassignedItems.length > 0}
        onAddItems={openAddModal}
        onRemove={handleRemove}
      />

      {showAddModal && (
        <AddItemsModal
          binName={bin.name}
          filteredItems={filteredUnassigned}
          search={addSearch}
          onSearchChange={setAddSearch}
          selectedItems={selectedItems}
          onToggleItem={toggleItem}
          onCancel={closeAddModal}
          onAdd={() => startTransition(handleAddSelected)}
          isPending={isPending}
          error={error}
        />
      )}
    </div>
  );
}
