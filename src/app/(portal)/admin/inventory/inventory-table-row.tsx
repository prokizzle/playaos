"use client";

import type { InventoryItem } from "./inventory.types";
import { InventoryEditModal } from "./inventory-edit-modal";

interface InventoryTableRowProps {
  item: InventoryItem;
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  locations: readonly string[];
  locationLabels: Record<string, string>;
  updateAction: (formData: FormData) => Promise<void>;
  deleteAction: (formData: FormData) => Promise<void>;
  /** When false, omit the Category column (e.g. kitchen inventory where all are kitchen) */
  showCategory?: boolean;
}

export function InventoryTableRow({
  item,
  categories,
  categoryLabels,
  locations,
  locationLabels,
  updateAction,
  deleteAction,
  showCategory = true,
}: InventoryTableRowProps) {
  const needPurchase = (item.quantity_needed ?? 0) > item.quantity_on_hand;

  return (
    <tr>
      <td>
        <div className="flex flex-col gap-0.5">
          <div className="font-medium">{item.name ?? "—"}</div>
          {item.description && <div className="text-base-content/60 text-sm">{item.description}</div>}
        </div>
      </td>
      {showCategory && (
        <td>
          <span className="badge badge-outline">{categoryLabels[item.category]}</span>
        </td>
      )}
      <td className="text-sm">{locationLabels[item.location]}</td>
      <td className="text-right font-mono">{item.quantity_on_hand}</td>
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
          locationLabels={locationLabels}
          updateAction={updateAction}
          deleteAction={deleteAction}
          lockCategory={!showCategory}
        />
      </td>
    </tr>
  );
}
