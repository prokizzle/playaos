import type { JSX } from "react";

import { Check, Trash2 } from "lucide-react";

import type { PackingStatus } from "@/lib/contracts/packing-list";
import { cn } from "@/lib/utils";

import { PRIORITY_LABELS, STATUS_OPTIONS, TRUNCATE_AT } from "../packing-list.constants";
import { getIsLongNote } from "../packing-list.utils";
import type { PackingListItem } from "../types/packing-list-item";

interface PackingItemRowProps {
  canSetReview?: boolean;
  item: PackingListItem;
  isExpanded: boolean;
  isPending: boolean;
  onToggleNote: (itemId: string) => void;
  onStatusChange: (itemId: string, status: PackingStatus, isCustom: boolean) => void;
  onDeleteCustomItem: (itemId: string) => void;
}

export function PackingItemRow({
  item,
  canSetReview = true,
  isExpanded,
  isPending,
  onToggleNote,
  onStatusChange,
  onDeleteCustomItem,
}: PackingItemRowProps): JSX.Element {
  const isLongNote = getIsLongNote(item.notes);
  const activeOption = STATUS_OPTIONS.find((option) => option.value === item.status);
  const borderClass = activeOption?.border ?? "border-base-300";

  return (
    <div
      className={cn(
        "rounded-box border-l-4 bg-base-100 px-3 py-2 shadow-xs",
        borderClass,
        item.status === "packed" && "opacity-60",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="inline-flex w-4 shrink-0 items-center justify-center">
          {item.status === "packed" && <Check className="h-4 w-4 text-success" />}
        </span>
        <span className={cn("flex-1 font-medium", item.status === "packed" && "line-through")}>{item.name}</span>
        {item.priority && (
          <span className={`badge badge-sm ${PRIORITY_LABELS[item.priority]?.class || "badge-ghost"}`}>
            {PRIORITY_LABELS[item.priority]?.label || item.priority}
          </span>
        )}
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

      {item.notes && (
        <div className="mt-1 ml-6 text-base-content/70 text-xs">
          {isLongNote ? (
            <button
              type="button"
              className="inline-flex w-full items-start gap-1 text-left"
              aria-expanded={isExpanded}
              aria-controls={`${item.id}-notes-expanded`}
              aria-label={`${isExpanded ? "Hide" : "Show"} full note for ${item.name}`}
              onClick={() => onToggleNote(item.id)}
            >
              <span className="inline-block max-w-full truncate">{item.notes.slice(0, TRUNCATE_AT)}…</span>
              <span className="link ml-1 text-xs">{isExpanded ? "less" : "more"}</span>
            </button>
          ) : (
            item.notes
          )}
        </div>
      )}

      {isExpanded && item.notes && (
        <div
          id={`${item.id}-notes-expanded`}
          className="mt-1 ml-6 rounded bg-base-200 p-2 text-base-content/80 text-sm"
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

      <div className="mt-1.5 ml-6 flex flex-wrap justify-end gap-1">
        {STATUS_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`btn btn-xs w-20 ${item.status === option.value ? option.color : "btn-outline"}`}
            onClick={() => onStatusChange(item.id, option.value, item.isCustom)}
            disabled={isPending || (option.value === "review" && !canSetReview)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
