"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { Pencil, Trash2, X } from "lucide-react";
export interface SapTableAssignment {
  id: string;
  userId: string;
  sapNumber: string | null;
  memberName: string;
  memberEmail: string;
  vehicleDescription: string | null;
  licensePlate: string | null;
  arrivalDate: string | null;
  memberArrivalDate: string | null;
  notes: string | null;
}

interface SapAssignmentsTableProps {
  assignments: SapTableAssignment[];
  year: number;
  /** Omit both for a read-only table (an archived event): no edit or remove controls. */
  updateAction?: (formData: FormData) => Promise<Result<void>>;
  deleteAction?: (formData: FormData) => Promise<Result<void>>;
}

export function SapAssignmentsTable({ assignments, year, updateAction, deleteAction }: SapAssignmentsTableProps) {
  const readOnly = !updateAction || !deleteAction;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const editingAssignment = assignments.find((a) => a.id === editingId);

  function openEdit(id: string) {
    setEditingId(id);
    dialogRef.current?.showModal();
  }

  function closeEdit() {
    dialogRef.current?.close();
    setEditingId(null);
  }

  async function handleUpdate(formData: FormData) {
    if (!updateAction) return;
    setIsPending(true);
    setError(null);
    try {
      const result = await updateAction(formData);
      if (!result.success) {
        setError(result.error ?? "Failed to update assignment");
        return;
      }
      closeEdit();
    } catch {
      setError("Failed to update assignment");
    } finally {
      setIsPending(false);
    }
  }

  async function handleDelete(assignmentId: string) {
    if (pendingDeleteId || !deleteAction) return;
    setError(null);
    setPendingDeleteId(assignmentId);
    try {
      const fd = new FormData();
      fd.set("assignmentId", assignmentId);
      const result = await deleteAction(fd);
      if (!result.success) setError(result.error ?? "Failed to delete assignment");
    } catch {
      setError("Failed to delete assignment");
    } finally {
      setPendingDeleteId(null);
    }
  }

  return (
    <>
      <div className="card overflow-hidden bg-base-100 shadow">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-lg">Current Assignments</h2>
        </div>
        {error && (
          <div role="alert" className="alert alert-error mx-6 mt-4">
            <span>{error}</span>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Member</th>
                <th>SAP #</th>
                <th>Build Role</th>
                <th>Playa Start</th>
                <th>Member Arrival</th>
                <th>Notes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-base-content/60">
                    No SAPs assigned yet
                  </td>
                </tr>
              ) : (
                assignments.map((assignment) => (
                  <tr key={assignment.id}>
                    <td>
                      <div className="font-medium">{assignment.memberName}</div>
                      <div className="text-base-content/60 text-sm">{assignment.memberEmail}</div>
                    </td>
                    <td>
                      {assignment.sapNumber ? (
                        <span className="badge badge-outline badge-sm font-mono">{assignment.sapNumber}</span>
                      ) : (
                        <span className="text-base-content/30">-</span>
                      )}
                    </td>
                    <td>{assignment.vehicleDescription || <span className="text-base-content/30">-</span>}</td>
                    <td>{assignment.arrivalDate || <span className="text-base-content/30">-</span>}</td>
                    <td>{assignment.memberArrivalDate || <span className="text-base-content/30">-</span>}</td>
                    <td className="max-w-xs truncate text-base-content/60 text-sm">
                      {assignment.notes || <span className="text-base-content/30">-</span>}
                    </td>
                    <td>
                      {readOnly ? null : (
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(assignment.id)}
                            title="Edit"
                            aria-label={`Edit SAP assignment for ${assignment.memberName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-error"
                            disabled={pendingDeleteId === assignment.id}
                            onClick={() => handleDelete(assignment.id)}
                            title="Remove"
                            aria-label={`Remove SAP assignment for ${assignment.memberName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Modal */}
      <dialog ref={dialogRef} className="modal">
        <div className="modal-box">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg">Edit SAP Assignment</h3>
            <Button variant="ghost" size="sm" className="btn-square" onClick={closeEdit} aria-label="Close edit dialog">
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          {editingAssignment && (
            <form action={handleUpdate} className="mt-4 space-y-4">
              <input type="hidden" name="assignmentId" value={editingAssignment.id} />

              <div className="rounded-lg bg-base-200 p-3">
                <div className="font-medium">{editingAssignment.memberName}</div>
                <div className="text-base-content/60 text-sm">{editingAssignment.memberEmail}</div>
              </div>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-sap-number">
                  SAP Number
                </label>
                <input
                  id="edit-sap-number"
                  type="text"
                  name="sapNumber"
                  defaultValue={editingAssignment.sapNumber ?? ""}
                  placeholder={`e.g., SAP-${year}-001`}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-vehicle-description">
                  Build Role/Team
                </label>
                <input
                  id="edit-vehicle-description"
                  type="text"
                  name="vehicleDescription"
                  defaultValue={editingAssignment.vehicleDescription ?? ""}
                  placeholder="e.g., Infrastructure Lead"
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <div className="grid grid-cols-2 gap-4">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-arrival-date">
                    Playa Start Date
                  </label>
                  <input
                    id="edit-arrival-date"
                    type="date"
                    name="arrivalDate"
                    defaultValue={editingAssignment.arrivalDate ?? ""}
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="edit-member-arrival">
                    Member Arrival
                  </label>
                  <input
                    id="edit-member-arrival"
                    type="text"
                    value={editingAssignment.memberArrivalDate ?? "Not set"}
                    disabled
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
              </div>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-license-plate">
                  License Plate
                </label>
                <input
                  id="edit-license-plate"
                  type="text"
                  name="licensePlate"
                  defaultValue={editingAssignment.licensePlate ?? ""}
                  placeholder="e.g., ABC-1234"
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="edit-notes">
                  Notes
                </label>
                <textarea
                  id="edit-notes"
                  name="notes"
                  defaultValue={editingAssignment.notes ?? ""}
                  className="textarea textarea-bordered w-full bg-base-200"
                  rows={2}
                />
              </fieldset>

              <div className="modal-action">
                <Button variant="ghost" onClick={closeEdit}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit" loading={isPending}>
                  {isPending ? "Saving..." : "Save Changes"}
                </Button>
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
