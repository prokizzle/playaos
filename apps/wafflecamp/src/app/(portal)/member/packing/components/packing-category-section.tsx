import type { JSX } from "react";

import { Plus } from "lucide-react";

import type { PackingStatus } from "@/lib/contracts/packing-list";

import type { CategoryWithItems } from "../packing-list.selectors";
import { AddCustomPackingItemForm } from "./add-custom-packing-item-form";
import { PackingItemRow } from "./packing-item-row";

interface PackingCategorySectionProps {
  canSetReview?: boolean;
  category: CategoryWithItems;
  showAddForm: boolean;
  isPending: boolean;
  expandedNoteId: string | null;
  pendingItemIds: Set<string>;
  onToggleAddForm: () => void;
  onAddCustomItem: (formData: FormData) => void;
  onToggleNote: (itemId: string) => void;
  onStatusChange: (itemId: string, status: PackingStatus, isCustom: boolean) => void;
  onDeleteCustomItem: (itemId: string) => void;
}

export function PackingCategorySection({
  category,
  canSetReview = true,
  showAddForm,
  isPending,
  expandedNoteId,
  pendingItemIds,
  onToggleAddForm,
  onAddCustomItem,
  onToggleNote,
  onStatusChange,
  onDeleteCustomItem,
}: PackingCategorySectionProps): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h3 className="card-title">{category.name}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleAddForm}>
            <Plus className="h-4 w-4" />
            Add Item
          </button>
        </div>

        {showAddForm && (
          <AddCustomPackingItemForm
            categoryId={category.id}
            isPending={isPending}
            onSubmit={onAddCustomItem}
            onCancel={onToggleAddForm}
          />
        )}

        <div className="space-y-2">
          {category.items.map((item) => (
            <PackingItemRow
              canSetReview={canSetReview}
              key={item.id}
              item={item}
              isExpanded={expandedNoteId === item.id}
              isPending={pendingItemIds.has(item.id)}
              onToggleNote={onToggleNote}
              onStatusChange={onStatusChange}
              onDeleteCustomItem={onDeleteCustomItem}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
