"use client";

import { type JSX, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { SHELTER_TYPE_LABELS } from "@/lib/contracts/shelters";
import type { Result } from "@/lib/errors/result";

export interface AdminMemberShelterPanelActions {
  adminAssignToShelter: (
    shelterId: string,
    userId: string,
    options?: { forceOverCapacity?: boolean },
  ) => Promise<Result<void>>;
  adminMoveAssignment: (
    userId: string,
    toShelterId: string,
    options?: { forceOverCapacity?: boolean },
  ) => Promise<Result<void>>;
  removeShelterAssignment: (assignmentId: string) => Promise<Result<void>>;
}

export interface AdminMemberShelterAssignment {
  assignmentId: string;
  status: string;
  isOwner: boolean;
  shelter: {
    id: string;
    name: string | null;
    shelterType: string;
  };
}

export interface ShelterOption {
  id: string;
  name: string;
}

interface AdminMemberShelterPanelProps {
  memberId: string;
  assignment: AdminMemberShelterAssignment | null;
  shelterOptions: ShelterOption[];
  actions: AdminMemberShelterPanelActions;
}

function isCapacityError(error: string): boolean {
  return error.toLowerCase().includes("capacity");
}

export function AdminMemberShelterPanel({
  memberId,
  assignment,
  shelterOptions,
  actions,
}: AdminMemberShelterPanelProps): JSX.Element {
  const router = useRouter();
  const [selectedShelterId, setSelectedShelterId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingForce, setPendingForce] = useState<{
    mode: "assign" | "move";
    shelterId: string;
    error: string;
  } | null>(null);

  const selectableShelters = shelterOptions.filter((s) => s.id !== assignment?.shelter.id);

  async function runAssignOrMove(mode: "assign" | "move", shelterId: string, forceOverCapacity = false) {
    setLoading(true);
    setError(null);
    setPendingForce(null);

    try {
      const result =
        mode === "assign"
          ? await actions.adminAssignToShelter(shelterId, memberId, { forceOverCapacity })
          : await actions.adminMoveAssignment(memberId, shelterId, { forceOverCapacity });

      if (!result.success) {
        if (!forceOverCapacity && isCapacityError(result.error)) {
          setPendingForce({ mode, shelterId, error: result.error });
          return;
        }
        setError(result.error);
        return;
      }

      setSelectedShelterId("");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLeave() {
    if (!assignment) return;
    setLoading(true);
    setError(null);
    try {
      const result = await actions.removeShelterAssignment(assignment.assignmentId);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const shelterTypeLabel =
    assignment &&
    (SHELTER_TYPE_LABELS[assignment.shelter.shelterType as keyof typeof SHELTER_TYPE_LABELS] ??
      assignment.shelter.shelterType);

  return (
    <div className="card mb-6 bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="card-title text-lg">Shelter</h2>
            <p className="text-base-content/60 text-sm">Current-year assignment</p>
          </div>
          <Link href="/admin/shelters" className="btn btn-ghost btn-sm">
            Open shelters
          </Link>
        </div>
      </div>
      <div className="card-body space-y-4">
        {error && (
          <div role="alert" className="alert alert-error">
            <span>{error}</span>
          </div>
        )}
        {pendingForce && (
          <div role="alert" className="alert alert-warning">
            <div className="flex-1">
              <p className="text-sm">{pendingForce.error}</p>
              <p className="text-xs">Continue anyway?</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-warning btn-xs"
                disabled={loading}
                onClick={() => runAssignOrMove(pendingForce.mode, pendingForce.shelterId, true)}
              >
                Force
              </button>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPendingForce(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {assignment ? (
          <div className="space-y-1">
            <p className="font-medium">{assignment.shelter.name || "Unnamed shelter"}</p>
            <p className="text-base-content/60 text-sm">
              {shelterTypeLabel}
              {" · "}
              <span className="capitalize">{assignment.status}</span>
              {assignment.isOwner ? " · Owner" : ""}
            </p>
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">No shelter assignment</p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
          <fieldset className="fieldset min-w-0 flex-1 sm:max-w-xs">
            <label className="fieldset-legend" htmlFor="admin-member-shelter-select">
              {assignment ? "Move to shelter" : "Assign to shelter"}
            </label>
            <select
              id="admin-member-shelter-select"
              className="select select-bordered w-full bg-base-200"
              value={selectedShelterId}
              onChange={(e) => setSelectedShelterId(e.target.value)}
              disabled={loading || selectableShelters.length === 0}
            >
              <option value="">Select shelter…</option>
              {selectableShelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </fieldset>

          {assignment ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loading || !selectedShelterId}
              onClick={() => runAssignOrMove("move", selectedShelterId)}
            >
              Move
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loading || !selectedShelterId}
              onClick={() => runAssignOrMove("assign", selectedShelterId)}
            >
              Assign
            </button>
          )}

          {assignment && (
            <button type="button" className="btn btn-error btn-outline btn-sm" disabled={loading} onClick={handleLeave}>
              Leave
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
