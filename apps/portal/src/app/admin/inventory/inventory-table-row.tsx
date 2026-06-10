"use client";

import type { InventoryItem, InventoryLocationRow } from "./inventory.types";
import { InventoryEditModal } from "./inventory-edit-modal";

interface InventoryTableRowProps {
  item: InventoryItem;
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  locations: InventoryLocationRow[];
  updateAction: (formData: FormData) => Promise<{ error?: string }>;
  deleteAction: (formData: FormData) => Promise<{ error?: string }>;
  /** When false, omit the Category column (e.g. kitchen inventory where all are kitchen) */
  showCategory?: boolean;
}

export function InventoryTableRow({
  item,
  categories,
  categoryLabels,
  locations,
  updateAction,
  deleteAction,
  showCategory = true,
}: InventoryTableRowProps) {
  const needPurchase = (item.quantityNeeded ?? 0) > item.quantityOnHand;

  return (
    <tr>
      <td>
        <div className="flex flex-col gap-0.5">
          <div className="font-medium">{item.name ?? "—"}</div>
          {item.description && <div className="text-base-content/60 text-sm">{item.description}</div>}
        </div>
      </td>
      {showCategory && (
        <td className="hidden md:table-cell">
          <span className="badge badge-outline">{categoryLabels[item.category]}</span>
        </td>
      )}
      <td className="hidden text-sm sm:table-cell">{item.locationName}</td>
      <td className="text-right font-mono">{item.quantityOnHand}</td>
      <td>
        {needPurchase ? (
          <span className="badge badge-warning badge-sm">Yes</span>
        ) : (
          <span className="badge badge-ghost badge-sm">No</span>
        )}
      </td>
      <td>
        <InventoryEditModal
          item={item}
          categories={categories}
          categoryLabels={categoryLabels}
          locations={locations}
          updateAction={updateAction}
          deleteAction={deleteAction}
          lockCategory={!showCategory}
        />
      </td>
    </tr>
  );
}
