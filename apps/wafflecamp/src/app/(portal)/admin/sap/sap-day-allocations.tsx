"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { format, parseISO } from "date-fns";
import { Pencil, Plus, Trash2, X } from "lucide-react";

import type { SapMutationResult } from "./actions";

export interface DayAllocation {
  id: string;
  accessDate: string;
  slotsAvailable: number;
  assignedCount: number;
  remaining: number;
  notes: string | null;
}

interface SapDayAllocationsProps {
  dayAllocations: DayAllocation[];
  year: number;
  addAction: (formData: FormData) => Promise<SapMutationResult>;
  updateAction: (formData: FormData) => Promise<SapMutationResult>;
  deleteAction: (formData: FormData) => Promise<SapMutationResult>;
}

export function SapDayAllocations({
  dayAllocations,
  year,
  addAction,
  updateAction,
  deleteAction,
}: SapDayAllocationsProps) {
  const router = useRouter();
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const editDialogRef = useRef<HTMLDialogElement>(null);

  const editingAllocation = dayAllocations.find((da) => da.id === editingId);

  const totalSlots = dayAllocations.reduce((sum, da) => sum + da.slotsAvailable, 0);
  const totalAssigned = dayAllocations.reduce((sum, da) => sum + da.assignedCount, 0);
  const totalRemaining = totalSlots - totalAssigned;

  async function handleAdd(formData: FormData) {
    setFormError(null);
    setEditError(null);
    setIsPending(true);
    try {
      const result = await addAction(formData);
      if (result.error) {
        setFormError(result.error);
        return;
      }
      setShowAddForm(false);
      router.refresh();
    } catch {
      setFormError("Failed to add day allocation. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleUpdate(formData: FormData) {
    setEditError(null);
    setIsPending(true);
    try {
      const result = await updateAction(formData);
      if (result.error) {
        setEditError(result.error);
        return;
      }
      editDialogRef.current?.close();
      setEditingId(null);
      router.refresh();
    } catch {
      setEditError("Failed to update day allocation. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleDelete(allocationId: string) {
    if (isPending) return;
    setFormError(null);
    setEditError(null);
    setIsPending(true);
    const fd = new FormData();
    fd.set("allocationId", allocationId);
    try {
      const result = await deleteAction(fd);
      if (result.error) {
        setFormError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setFormError("Failed to delete day allocation. Please try again.");
    } finally {
      setIsPending(false);
    }
  }

  function openEdit(id: string) {
    setEditError(null);
    setEditingId(id);
    editDialogRef.current?.showModal();
  }

  function closeEdit() {
    setEditError(null);
    editDialogRef.current?.close();
    setEditingId(null);
  }

  return (
    <>
      <div className="card bg-base-100 shadow">
        <div className="card-body flex items-center justify-between border-base-300 border-b">
          <div>
            <h2 className="font-semibold text-lg">SAP Distribution by Day</h2>
            <p className="mt-1 text-base-content/60 text-sm">Define how many SAPs are available for each access date</p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setShowAddForm(!showAddForm);
              setFormError(null);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Day
          </button>
        </div>

        <div className="card-body">
          {formError && (
            <div role="alert" className="alert alert-error mb-4">
              <span>{formError}</span>
            </div>
          )}
          {/* Add form */}
          {showAddForm && (
            <form action={handleAdd} className="mb-4 rounded-lg border border-base-300 bg-base-200/50 p-4">
              <input type="hidden" name="year" value={year} />
              <div className="flex flex-wrap items-end gap-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="new-day-date">
                    Access Date *
                  </label>
                  <input
                    id="new-day-date"
                    type="date"
                    name="accessDate"
                    required
                    className="input input-bordered input-sm bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="new-day-slots">
                    SAPs Available *
                  </label>
                  <input
                    id="new-day-slots"
                    type="number"
                    name="slotsAvailable"
                    required
                    min="1"
                    defaultValue={1}
                    className="input input-bordered input-sm w-20 bg-base-200"
                  />
                </fieldset>
                <fieldset className="fieldset flex-1">
                  <label className="fieldset-legend" htmlFor="new-day-notes">
                    Notes
                  </label>
                  <input
                    id="new-day-notes"
                    type="text"
                    name="notes"
                    placeholder="e.g., Build crew early access"
                    className="input input-bordered input-sm w-full bg-base-200"
                  />
                </fieldset>
                <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
                  {isPending ? "Adding..." : "Add"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setShowAddForm(false);
                    setFormError(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Day allocations table */}
          {dayAllocations.length === 0 ? (
            <div className="py-8 text-center text-base-content/60">
              <p>No day-level allocations defined yet.</p>
              <p className="mt-1 text-sm">Add access dates above, or use the overall allocation setting below.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-sm table w-full">
                <thead>
                  <tr>
                    <th>Access Date</th>
                    <th className="text-center">Available</th>
                    <th className="text-center">Assigned</th>
                    <th className="text-center">Remaining</th>
                    <th>Notes</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {dayAllocations.map((da) => {
                    const isFull = da.remaining <= 0;
                    return (
                      <tr key={da.id} className={isFull ? "bg-error/5" : ""}>
                        <td className="font-medium">{format(parseISO(da.accessDate), "EEE, MMM d")}</td>
                        <td className="text-center font-mono">{da.slotsAvailable}</td>
                        <td className="text-center font-mono">{da.assignedCount}</td>
                        <td className="text-center">
                          <span className={`badge badge-sm ${da.remaining > 0 ? "badge-success" : "badge-error"}`}>
                            {da.remaining}
                          </span>
                        </td>
                        <td className="max-w-xs truncate text-base-content/60 text-sm">
                          {da.notes || <span className="text-base-content/30">-</span>}
                        </td>
                        <td>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => openEdit(da.id)}
                              title="Edit"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs text-error"
                              onClick={() => handleDelete(da.id)}
                              title="Remove"
                              disabled={da.assignedCount > 0}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-base-300 border-t-2 font-semibold">
                    <td>Total</td>
                    <td className="text-center font-mono">{totalSlots}</td>
                    <td className="text-center font-mono">{totalAssigned}</td>
                    <td className="text-center">
                      <span className={`badge badge-sm ${totalRemaining > 0 ? "badge-success" : "badge-error"}`}>
                        {totalRemaining}
                      </span>
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Edit Modal */}
      <dialog ref={editDialogRef} className="modal">
        <div className="modal-box max-w-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg">Edit Day Allocation</h3>
            <button type="button" onClick={closeEdit} className="btn btn-ghost btn-sm btn-square">
              <X className="h-4 w-4" />
            </button>
          </div>

          {editError && (
            <div role="alert" className="alert alert-error mt-3">
              <span>{editError}</span>
            </div>
          )}

          {editingAllocation && (
            <form action={handleUpdate} className="mt-4 space-y-4">
              <input type="hidden" name="allocationId" value={editingAllocation.id} />

              <div className="rounded-lg bg-base-200 p-3 text-center font-medium">
                {format(parseISO(editingAllocation.accessDate), "EEEE, MMMM d, yyyy")}
              </div>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-day-slots">
                  SAPs Available
                </label>
                <input
                  id="edit-day-slots"
                  type="number"
                  name="slotsAvailable"
                  required
                  min={editingAllocation.assignedCount}
                  defaultValue={editingAllocation.slotsAvailable}
                  className="input input-bordered w-full bg-base-200"
                />
                {editingAllocation.assignedCount > 0 && (
                  <p className="mt-1 text-base-content/60 text-xs">
                    Minimum {editingAllocation.assignedCount} (currently assigned)
                  </p>
                )}
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-day-notes">
                  Notes
                </label>
                <input
                  id="edit-day-notes"
                  type="text"
                  name="notes"
                  defaultValue={editingAllocation.notes ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <div className="modal-action">
                <button type="button" className="btn btn-ghost" onClick={closeEdit}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isPending}>
                  {isPending ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
