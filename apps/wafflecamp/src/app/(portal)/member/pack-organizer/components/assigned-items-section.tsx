import type { JSX } from "react";

import { Package, Plus, X } from "lucide-react";

import { buildPackableItemListKey } from "../pack-organizer.utils";
import type { PackableItem } from "../types/packable-item";
import { PriorityBadge } from "./priority-badge";

interface AssignedItemsSectionProps {
  assignedItems: PackableItem[];
  isPending: boolean;
  canAddItems: boolean;
  onAddItems: () => void;
  onRemove: (itemId: string, isCustom: boolean, itemName: string) => void;
}

export const AssignedItemsSection = ({
  assignedItems,
  isPending,
  canAddItems,
  onAddItems,
  onRemove,
}: AssignedItemsSectionProps): JSX.Element => (
  <div className="card bg-base-100 shadow">
    <div className="border-base-300 border-b bg-base-200/50 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Items in this bin</h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={onAddItems} disabled={!canAddItems}>
          <Plus className="h-4 w-4" />
          Add Items
        </button>
      </div>
    </div>
    {assignedItems.length === 0 ? (
      <div className="card-body text-center">
        <Package className="mx-auto h-12 w-12 text-base-content/30" />
        <p className="text-base-content/60">No items in this bin yet. Add items to get started.</p>
      </div>
    ) : (
      <ul className="divide-y divide-base-300">
        {assignedItems.map((item) => (
          <li key={buildPackableItemListKey(item.isCustom, item.id)} className="flex items-center gap-3 px-4 py-3">
            <PriorityBadge priority={item.priority} />
            <span className="flex-1">{item.name}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs text-error"
              onClick={() => onRemove(item.id, item.isCustom, item.name)}
              disabled={isPending}
              title="Remove from bin"
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    )}
  </div>
);
