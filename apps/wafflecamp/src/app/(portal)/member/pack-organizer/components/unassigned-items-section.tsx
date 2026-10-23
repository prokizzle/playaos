import type { JSX } from "react";

import { Search } from "lucide-react";

import { buildPackableItemListKey } from "../pack-organizer.utils";
import type { BinWithCounts } from "../types/bin-with-counts";
import type { PackableItem } from "../types/packable-item";
import { PriorityBadge } from "./priority-badge";

interface UnassignedItemsSectionProps {
  unassignedItems: PackableItem[];
  filteredItems: PackableItem[];
  search: string;
  onSearchChange: (value: string) => void;
  bins: BinWithCounts[];
  assigningItemId: string | null;
  isPending: boolean;
  error: string | null;
  onStartAssign: (itemId: string) => void;
  onCancelAssign: () => void;
  onAssign: (binId: string, itemId: string, isCustom: boolean) => void;
}

export const UnassignedItemsSection = ({
  unassignedItems,
  filteredItems,
  search,
  onSearchChange,
  bins,
  assigningItemId,
  isPending,
  error,
  onStartAssign,
  onCancelAssign,
  onAssign,
}: UnassignedItemsSectionProps): JSX.Element => (
  <div className="card bg-base-100 shadow">
    <div className="border-base-300 border-b bg-base-200/50 p-4">
      <h2 className="font-semibold">Unassigned Items</h2>
      {unassignedItems.length > 5 && (
        <div className="relative">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-base-content/40" />
          <input
            type="text"
            placeholder="Search items..."
            className="input input-bordered input-sm w-full pl-9"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      )}
      {error && (
        <div role="alert" className="alert alert-error mx-4 mt-2 text-sm">
          {error}
        </div>
      )}
    </div>
    {filteredItems.length === 0 ? (
      <div className="card-body text-center">
        <p className="text-base-content/60">
          {unassignedItems.length === 0 ? "All items assigned to bins!" : "No items match your search"}
        </p>
      </div>
    ) : (
      <div className="max-h-[480px] overflow-y-auto">
        <ul className="divide-y divide-base-300">
          {filteredItems.map((item) => (
            <li key={buildPackableItemListKey(item.isCustom, item.id)} className="flex items-center gap-3 px-4 py-3">
              <PriorityBadge priority={item.priority} />
              <span className="flex-1">{item.name}</span>
              {bins.length > 0 ? (
                assigningItemId === item.id ? (
                  <div className="flex items-center gap-1">
                    {bins.map((bin) => (
                      <button
                        key={bin.id}
                        type="button"
                        className="btn btn-xs btn-outline"
                        disabled={isPending}
                        onClick={() => onAssign(bin.id, item.id, item.isCustom)}
                      >
                        {bin.name}
                      </button>
                    ))}
                    <button type="button" className="btn btn-xs btn-ghost" onClick={onCancelAssign}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={isPending}
                    onClick={() => onStartAssign(item.id)}
                  >
                    Assign
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    )}
  </div>
);
