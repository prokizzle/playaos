import type { JSX } from "react";

import { Search } from "lucide-react";

import { buildItemAssignmentKey } from "../pack-organizer.utils";
import type { PackableItem } from "../types/packable-item";
import { PriorityBadge } from "./priority-badge";

interface AddItemsModalProps {
  binName: string;
  filteredItems: PackableItem[];
  search: string;
  onSearchChange: (value: string) => void;
  selectedItems: Set<string>;
  onToggleItem: (key: string) => void;
  onCancel: () => void;
  onAdd: () => void;
  isPending: boolean;
  error: string | null;
}

export const AddItemsModal = ({
  binName,
  filteredItems,
  search,
  onSearchChange,
  selectedItems,
  onToggleItem,
  onCancel,
  onAdd,
  isPending,
  error,
}: AddItemsModalProps): JSX.Element => (
  <dialog className="modal modal-open">
    <div className="modal-box max-w-lg">
      <h3 className="font-bold text-lg">Add Items to {binName}</h3>
      {error && (
        <div role="alert" className="alert alert-error mt-3 text-sm">
          {error}
        </div>
      )}
      <div className="mt-4">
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
        <ul className="mt-4 max-h-64 space-y-2 overflow-y-auto">
          {filteredItems.map((item) => {
            const key = buildItemAssignmentKey(item.isCustom, item.id);
            return (
              <li key={key} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-base-200">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm checkbox-primary"
                  checked={selectedItems.has(key)}
                  onChange={() => onToggleItem(key)}
                />
                <PriorityBadge priority={item.priority} />
                <span className="flex-1">{item.name}</span>
              </li>
            );
          })}
          {filteredItems.length === 0 && (
            <li className="py-4 text-center text-base-content/60">No unassigned items found</li>
          )}
        </ul>
      </div>
      <div className="modal-action">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={selectedItems.size === 0 || isPending}
          onClick={onAdd}
        >
          Add {selectedItems.size > 0 ? `${selectedItems.size} item${selectedItems.size > 1 ? "s" : ""}` : "Selected"}
        </button>
      </div>
    </div>
    <form method="dialog" className="modal-backdrop">
      <button type="button" onClick={onCancel}>
        close
      </button>
    </form>
  </dialog>
);
