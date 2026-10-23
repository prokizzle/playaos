"use client";

import { useRef, useState } from "react";

interface VehiclePassSelectProps {
  userId: string;
  currentStatus: string;
  currentConfirmation: string | null;
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  updateAction: (formData: FormData) => Promise<void>;
}

export function VehiclePassSelect({
  userId,
  currentStatus,
  currentConfirmation,
  statuses,
  statusLabels,
  updateAction,
}: VehiclePassSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    setError(null);
    try {
      await updateAction(formData);
      setIsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="dropdown dropdown-end">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          setIsOpen(!isOpen);
          if (isOpen) setError(null);
        }}
      >
        Edit
      </button>

      {isOpen && (
        <div className="dropdown-content menu z-10 w-72 rounded-box bg-base-100 p-4 shadow">
          <form ref={formRef} action={handleSubmit} className="space-y-4">
            <input type="hidden" name="userId" value={userId} />

            <fieldset className="fieldset">
              <label className="fieldset-legend font-medium text-sm" htmlFor={`vehicle-pass-status-${userId}`}>
                Vehicle Pass
              </label>
              <select
                id={`vehicle-pass-status-${userId}`}
                name="status"
                defaultValue={currentStatus}
                className="select select-bordered select-sm w-full bg-base-200"
              >
                <option value="">Not Set</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend font-medium text-sm" htmlFor={`vehicle-pass-confirmation-${userId}`}>
                Confirmation #
              </label>
              <input
                id={`vehicle-pass-confirmation-${userId}`}
                type="text"
                name="confirmationNumber"
                defaultValue={currentConfirmation || ""}
                placeholder="e.g., VP-12345"
                className="input input-bordered input-sm w-full bg-base-200"
              />
            </fieldset>

            {error && <p className="text-error text-xs">{error}</p>}

            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary btn-sm flex-1" disabled={isPending}>
                {isPending ? "Saving..." : "Save"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setIsOpen(false);
                  setError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
