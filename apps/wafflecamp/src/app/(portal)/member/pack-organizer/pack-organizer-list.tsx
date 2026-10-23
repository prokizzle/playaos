"use client";

import type { JSX } from "react";
import { useMemo, useState, useTransition } from "react";

import type { Result } from "@/lib/errors/result";

import type { PackTransportType } from "./actions";
import { AssignmentProgressCard } from "./components/assignment-progress-card";
import { BinsSection } from "./components/bins-section";
import { UnassignedItemsSection } from "./components/unassigned-items-section";
import { filterPackableItemsBySearch } from "./pack-organizer.utils";
import type { BinWithCounts } from "./types/bin-with-counts";
import type { PackableItem } from "./types/packable-item";

export interface PackOrganizerListActions {
  createBin: (formData: FormData) => Promise<Result<void>>;
  updateBin: (binId: string, updates: { name?: string; transport_type?: PackTransportType }) => Promise<Result<void>>;
  deleteBin: (binId: string) => Promise<Result<void>>;
  assignItemToBin: (binId: string, itemId: string, isCustom: boolean) => Promise<Result<void>>;
}

interface PackOrganizerListProps {
  accountContainers?: boolean;
  bins: BinWithCounts[];
  unassignedItems: PackableItem[];
  totalPackableItems: number;
  assignedCount: number;
  actions: PackOrganizerListActions;
}

export function PackOrganizerList({
  accountContainers = false,
  bins,
  unassignedItems,
  totalPackableItems,
  assignedCount,
  actions,
}: PackOrganizerListProps): JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [assigningItemId, setAssigningItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredUnassigned = useMemo(
    () => filterPackableItemsBySearch(unassignedItems, search),
    [unassignedItems, search],
  );

  function handleAssign(binId: string, itemId: string, isCustom: boolean) {
    setAssigningItemId(itemId);
    startTransition(async () => {
      const result = await actions.assignItemToBin(binId, itemId, isCustom);
      if (!result.success) setError(result.error ?? "Failed to assign item");
      else setError(null);
    });
  }

  function handleDeleteBin(binId: string, binName: string) {
    const message = accountContainers
      ? `Delete "${binName}" from every year? All its item assignments will become unassigned.`
      : `Delete "${binName}"? Items will become unassigned.`;
    if (!confirm(message)) return;
    startTransition(async () => {
      const result = await actions.deleteBin(binId);
      if (!result.success) setError(result.error ?? "Failed to delete bin");
      else setError(null);
    });
  }

  function handleCreateBin(formData: FormData) {
    startTransition(async () => {
      const result = await actions.createBin(formData);
      if (!result.success) setError(result.error ?? "Failed to create bin");
      else {
        setError(null);
        setShowCreateForm(false);
      }
    });
  }

  return (
    <div className="space-y-6">
      <AssignmentProgressCard assignedCount={assignedCount} totalPackableItems={totalPackableItems} />

      <UnassignedItemsSection
        unassignedItems={unassignedItems}
        filteredItems={filteredUnassigned}
        search={search}
        onSearchChange={setSearch}
        bins={bins}
        assigningItemId={assigningItemId}
        isPending={isPending}
        error={error}
        onStartAssign={setAssigningItemId}
        onCancelAssign={() => setAssigningItemId(null)}
        onAssign={handleAssign}
      />

      <BinsSection
        accountContainers={accountContainers}
        bins={bins}
        isPending={isPending}
        showCreateForm={showCreateForm}
        onShowCreateForm={() => setShowCreateForm(true)}
        onCancelCreate={() => setShowCreateForm(false)}
        onCreateBin={handleCreateBin}
        onDeleteBin={handleDeleteBin}
      />
    </div>
  );
}
