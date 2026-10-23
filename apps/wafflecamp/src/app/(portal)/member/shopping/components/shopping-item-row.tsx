import type { JSX } from "react";

import { Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";

import { PRIORITY_BADGES, TRUNCATE_AT } from "../shopping-list.constants";
import { getIsLongNote } from "../shopping-list.utils";
import type { ShoppingListItem } from "../types/shopping-list-item";

interface ShoppingItemRowProps {
  item: ShoppingListItem;
  isChecked: boolean;
  isExpanded: boolean;
  isPending: boolean;
  onToggleChecked: () => void;
  onToggleNote: (itemId: string) => void;
  onDeleteCustomItem: (itemId: string) => void;
}

export function ShoppingItemRow({
  item,
  isChecked,
  isExpanded,
  isPending,
  onToggleChecked,
  onToggleNote,
  onDeleteCustomItem,
}: ShoppingItemRowProps): JSX.Element {
  const isLongNote = getIsLongNote(item.notes);

  return (
    <li className={cn("px-4 py-3", isChecked && "opacity-60")}>
      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          className="checkbox checkbox-sm checkbox-primary"
          checked={isChecked}
          onChange={onToggleChecked}
          aria-label={`Mark ${item.name} as acquired`}
          disabled={isPending}
        />
        {item.priority && PRIORITY_BADGES[item.priority] && (
          <span className={`badge badge-sm ${PRIORITY_BADGES[item.priority].class}`}>
            {PRIORITY_BADGES[item.priority].label}
          </span>
        )}
        <span className={cn("flex-1", isChecked && "line-through")}>{item.name}</span>
        {item.isCustom && (
          <button
            type="button"
            className="btn btn-ghost btn-xs text-error"
            onClick={() => onDeleteCustomItem(item.id)}
            title="Delete custom item"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {item.notes && !isExpanded && (
        <div className="mt-1 ml-10 text-base-content/70 text-xs">
          {isLongNote ? (
            <button
              type="button"
              className="inline-flex w-full items-start gap-1 text-left"
              aria-expanded={false}
              aria-controls={`${item.id}-notes-expanded`}
              aria-label={`Show full note for ${item.name}`}
              onClick={() => onToggleNote(item.id)}
            >
              <span className="inline-block max-w-full truncate">{item.notes.slice(0, TRUNCATE_AT)}…</span>
              <span className="link ml-1 text-xs">more</span>
            </button>
          ) : (
            item.notes
          )}
        </div>
      )}

      {isExpanded && item.notes && (
        <div
          id={`${item.id}-notes-expanded`}
          className="mt-1 ml-10 rounded bg-base-200 p-2 text-base-content/80 text-sm"
        >
          <button
            type="button"
            aria-label={`Collapse full note for ${item.name}`}
            className="w-full text-left"
            onClick={() => onToggleNote(item.id)}
          >
            {item.notes}
          </button>
        </div>
      )}
    </li>
  );
}
