"use client";

import { useRef, useState, useTransition } from "react";

import type { InventoryItem, InventoryLocationRow } from "./inventory.types";

interface InventoryEditModalProps {
  item: InventoryItem;
  categories: readonly string[];
  categoryLabels: Record<string, string>;
  locations: InventoryLocationRow[];
  updateAction: (formData: FormData) => Promise<{ error?: string }>;
  deleteAction: (formData: FormData) => Promise<{ error?: string }>;
  /** When true, category is locked and hidden (e.g. kitchen inventory) */
  lockCategory?: boolean;
}

export function InventoryEditModal({
  item,
  categories,
  categoryLabels,
  locations,
  updateAction,
  deleteAction,
  lockCategory = false,
}: InventoryEditModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isPending, startUpdateTransition] = useTransition();
  const [isDeleting, startDeleteTransition] = useTransition();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  function open() {
    setShowDeleteConfirm(false);
    setUpdateError(null);
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
  }

  function handleUpdate(formData: FormData) {
    setUpdateError(null);
    startUpdateTransition(async () => {
      try {
        const result = await updateAction(formData);
        if (result?.error) {
          setUpdateError(result.error);
        } else {
          close();
        }
      } catch {
        setUpdateError("An unexpected error occurred");
      }
    });
  }

  function handleDelete() {
    // Build the FormData ourselves so the trigger can be a plain button —
    // a nested <form action=…> inside the update <form> is invalid HTML
    // and was triggering unpredictable submit behavior.
    const fd = new FormData();
    fd.set("itemId", item.id);
    setUpdateError(null);
    startDeleteTransition(async () => {
      try {
        const result = await deleteAction(fd);
        if (result?.error) {
          setUpdateError(result.error);
        } else {
          close();
        }
      } catch {
        setUpdateError("An unexpected error occurred");
      }
    });
  }

  return (
    <>
      <button type="button" className="btn btn-ghost btn-xs" onClick={open}>
        Edit
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box w-11/12 max-w-2xl">
          <form method="dialog">
            <button type="submit" aria-label="Close" className="btn btn-sm btn-circle btn-ghost absolute top-2 right-2">
              ✕
            </button>
          </form>

          <h3 className="font-bold text-lg">Edit Inventory Item</h3>

          <form action={handleUpdate} className="mt-4 space-y-4">
            <input type="hidden" name="itemId" value={item.id} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <fieldset className="fieldset md:col-span-2">
                <label className="fieldset-legend" htmlFor={`edit-name-${item.id}`}>
                  Item Name *
                </label>
                <input
                  id={`edit-name-${item.id}`}
                  type="text"
                  name="name"
                  required
                  defaultValue={item.name ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              {!lockCategory && (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor={`edit-category-${item.id}`}>
                    Category
                  </label>
                  <select
                    id={`edit-category-${item.id}`}
                    name="category"
                    defaultValue={item.category}
                    className="select select-bordered w-full bg-base-200"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {categoryLabels[cat]}
                      </option>
                    ))}
                  </select>
                </fieldset>
              )}

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-location-${item.id}`}>
                  Location
                </label>
                <select
                  id={`edit-location-${item.id}`}
                  name="locationId"
                  defaultValue={item.locationId}
                  className="select select-bordered w-full bg-base-200"
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-qty-on-hand-${item.id}`}>
                  Qty On Hand
                </label>
                <input
                  id={`edit-qty-on-hand-${item.id}`}
                  type="number"
                  name="quantityOnHand"
                  defaultValue={item.quantityOnHand}
                  min="0"
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-qty-needed-${item.id}`}>
                  Qty Needed
                </label>
                <input
                  id={`edit-qty-needed-${item.id}`}
                  type="number"
                  name="quantityNeeded"
                  defaultValue={item.quantityNeeded ?? 0}
                  min="0"
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-unit-cost-${item.id}`}>
                  Unit Cost ($)
                </label>
                <input
                  id={`edit-unit-cost-${item.id}`}
                  type="number"
                  name="unitCost"
                  step="0.01"
                  min="0"
                  defaultValue={item.unitCost ?? ""}
                  placeholder="0.00"
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset md:col-span-2">
                <label className="fieldset-legend" htmlFor={`edit-purchase-url-${item.id}`}>
                  Purchase URL
                </label>
                <input
                  id={`edit-purchase-url-${item.id}`}
                  type="url"
                  name="purchaseUrl"
                  defaultValue={item.purchaseUrl ?? ""}
                  placeholder="https://..."
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`edit-description-${item.id}`}>
                Description
              </label>
              <input
                id={`edit-description-${item.id}`}
                type="text"
                name="description"
                defaultValue={item.description ?? ""}
                placeholder="Brief description..."
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`edit-notes-${item.id}`}>
                Notes
              </label>
              <textarea
                id={`edit-notes-${item.id}`}
                name="notes"
                defaultValue={item.notes ?? ""}
                placeholder="Additional notes..."
                className="textarea textarea-bordered w-full bg-base-200"
                rows={2}
              />
            </fieldset>

            {updateError && (
              <div role="alert" aria-live="assertive" className="alert alert-error py-2 text-sm">
                <span>{updateError}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <div>
                {showDeleteConfirm ? (
                  <div className="flex items-center gap-2">
                    <span className="text-error text-sm">Delete this item?</span>
                    <button type="button" className="btn btn-error btn-xs" onClick={handleDelete} disabled={isDeleting}>
                      {isDeleting ? "Deleting..." : "Confirm"}
                    </button>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowDeleteConfirm(false)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs text-error"
                    onClick={() => setShowDeleteConfirm(true)}
                  >
                    Delete
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost" onClick={close}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isPending}>
                  {isPending ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
