"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { AlertTriangle, CheckCircle, UserPlus } from "lucide-react";

import type { Result } from "@/lib/errors/result";

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: { id: string }[];
}

interface BatchAssignModalProps {
  memberIds: string[];
  shifts: Shift[];
  onAssign: (
    shiftId: string,
    userId: string,
    adminUserId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<Result<{ conflictType?: "availability"; error?: string } | undefined>>;
  currentUserId: string;
  onClose: () => void;
  onComplete: () => void;
}

interface AssignResult {
  memberId: string;
  success: boolean;
  error?: string;
}

export function BatchAssignModal({
  memberIds,
  shifts,
  onAssign,
  currentUserId,
  onClose,
  onComplete,
}: BatchAssignModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [results, setResults] = useState<AssignResult[] | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (memberIds.length > 0 && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
      setSelectedShiftId(null);
      setResults(null);
    }
    if (memberIds.length === 0 && dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [memberIds.length]);

  const availableShifts = shifts.filter((s) => {
    const openSlots = s.max_slots - s.signups.length;
    return openSlots >= 1;
  });

  const shiftsByDate = availableShifts.reduce(
    (acc, shift) => {
      if (!acc[shift.shift_date]) {
        acc[shift.shift_date] = [];
      }
      acc[shift.shift_date].push(shift);
      return acc;
    },
    {} as Record<string, Shift[]>,
  );

  async function handleAssignAll() {
    if (!selectedShiftId) return;

    setIsAssigning(true);
    const assignResults: AssignResult[] = [];

    startTransition(async () => {
      for (const memberId of memberIds) {
        const result = await onAssign(selectedShiftId, memberId, currentUserId, { forceAssign: false });

        // Handle soft availability conflict (returned as success with conflictType in data)
        const conflictData = result.success ? result.data : undefined;
        const isConflict = !!conflictData?.conflictType;

        assignResults.push({
          memberId,
          success: result.success && !isConflict,
          error: isConflict
            ? (conflictData?.error ?? "Member unavailable for this shift date")
            : result.success
              ? undefined
              : result.error,
        });
      }

      setResults(assignResults);
      setIsAssigning(false);
    });
  }

  function handleDone() {
    dialogRef.current?.close();
    onComplete();
    onClose();
  }

  function handleCancel() {
    dialogRef.current?.close();
    onClose();
  }

  const selectedShift = selectedShiftId ? shifts.find((s) => s.id === selectedShiftId) : null;
  const successCount = results?.filter((r) => r.success).length ?? 0;
  const failCount = results?.filter((r) => !r.success).length ?? 0;

  if (memberIds.length === 0) return null;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-lg">
        <h3 className="mb-2 font-bold text-lg">
          Assign {memberIds.length} Member{memberIds.length !== 1 ? "s" : ""} to Shift
        </h3>

        {results ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg bg-base-200 p-4">
              <CheckCircle className="h-6 w-6 text-success" />
              <div>
                <p className="font-medium">
                  Assigned {successCount} of {memberIds.length} member{memberIds.length !== 1 ? "s" : ""}
                </p>
                {failCount > 0 && <p className="text-sm text-warning">{failCount} skipped due to conflicts</p>}
              </div>
            </div>

            {failCount > 0 && (
              <div className="space-y-1">
                <p className="font-medium text-sm">Skipped:</p>
                {results
                  .filter((r) => !r.success)
                  .map((r) => (
                    <div key={r.memberId} className="flex items-center gap-2 text-sm">
                      <AlertTriangle className="h-3 w-3 text-warning" />
                      <span className="text-base-content/60">{r.error}</span>
                    </div>
                  ))}
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-primary" onClick={handleDone}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-4 text-base-content/60 text-sm">Select a shift to assign the selected members to:</p>

            <div className="max-h-64 space-y-4 overflow-y-auto">
              {Object.keys(shiftsByDate).length === 0 ? (
                <p className="py-8 text-center text-base-content/60">No shifts with open slots available</p>
              ) : (
                Object.entries(shiftsByDate)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([date, dateShifts]) => (
                    <div key={date}>
                      <p className="mb-1 font-medium text-base-content/60 text-xs">{date}</p>
                      <div className="space-y-1">
                        {dateShifts.map((shift) => {
                          const openSlots = shift.max_slots - shift.signups.length;
                          const isSelected = selectedShiftId === shift.id;
                          const hasEnoughSlots = openSlots >= memberIds.length;

                          return (
                            <button
                              key={shift.id}
                              type="button"
                              onClick={() => setSelectedShiftId(shift.id)}
                              className={`btn btn-sm btn-block justify-start gap-2 text-left ${
                                isSelected ? "btn-primary" : "btn-outline"
                              }`}
                            >
                              <span className="flex-1 truncate">
                                {shift.shift_type_name} ({shift.start_time.slice(0, 5)} - {shift.end_time.slice(0, 5)})
                              </span>
                              <span className={`badge badge-sm ${!hasEnoughSlots ? "badge-warning" : "badge-ghost"}`}>
                                {openSlots} open
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
              )}
            </div>

            {selectedShift && selectedShift.max_slots - selectedShift.signups.length < memberIds.length && (
              <div className="alert alert-warning mt-4">
                <AlertTriangle className="h-4 w-4" />
                <span className="text-sm">
                  This shift only has {selectedShift.max_slots - selectedShift.signups.length} open slot
                  {selectedShift.max_slots - selectedShift.signups.length !== 1 ? "s" : ""} but you selected{" "}
                  {memberIds.length} member{memberIds.length !== 1 ? "s" : ""}. Some may not be assigned.
                </span>
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn" onClick={handleCancel} disabled={isAssigning}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary gap-1"
                onClick={handleAssignAll}
                disabled={!selectedShiftId || isAssigning}
              >
                {isAssigning ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {isAssigning ? "Assigning..." : "Assign All"}
              </button>
            </div>
          </>
        )}
      </div>

      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleCancel}>
          close
        </button>
      </form>
    </dialog>
  );
}
