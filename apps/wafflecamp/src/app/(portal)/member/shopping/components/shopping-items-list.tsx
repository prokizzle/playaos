import type { JSX } from "react";

import type { ShoppingListItem } from "../types/shopping-list-item";
import { ShoppingItemRow } from "./shopping-item-row";

interface ShoppingItemsListProps {
  items: ShoppingListItem[];
  checkedItems: Set<string>;
  uncheckedItems: Set<string>;
  expandedNoteId: string | null;
  isPending: boolean;
  onToggleChecked: (itemId: string, isCustom: boolean, currentStatus: string) => void;
  onToggleNote: (itemId: string) => void;
  onDeleteCustomItem: (itemId: string) => void;
}

export function ShoppingItemsList({
  items,
  checkedItems,
  uncheckedItems,
  expandedNoteId,
  isPending,
  onToggleChecked,
  onToggleNote,
  onDeleteCustomItem,
}: ShoppingItemsListProps): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <ul className="divide-y divide-base-300">
        {items.map((item) => {
          const isChecked = (item.status === "have" && !uncheckedItems.has(item.id)) || checkedItems.has(item.id);

          return (
            <ShoppingItemRow
              key={item.id}
              item={item}
              isChecked={isChecked}
              isExpanded={expandedNoteId === item.id}
              isPending={isPending}
              onToggleChecked={() => onToggleChecked(item.id, item.isCustom, item.status)}
              onToggleNote={onToggleNote}
              onDeleteCustomItem={onDeleteCustomItem}
            />
          );
        })}
      </ul>
    </div>
  );
}
