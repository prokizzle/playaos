"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

interface VehiclePassStatusSelectProps {
  userId: string;
  currentStatus: string | null;
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  /** The scope token the page rendered (eventScopeToken); the action re-authorizes it. */
  scope: string;
  updateAction: (formData: FormData) => Promise<Result<void>>;
}

export function VehiclePassStatusSelect({
  userId,
  currentStatus,
  statuses,
  statusLabels,
  scope,
  updateAction,
}: VehiclePassStatusSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    setError(null);
    try {
      const result = await updateAction(formData);
      if (result.success) {
        setIsOpen(false);
      } else {
        setError(result.error);
      }
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="dropdown dropdown-end">
      <Button variant="ghost" size="sm" onClick={() => setIsOpen(!isOpen)}>
        Edit
      </Button>

      {isOpen && (
        <div className="dropdown-content menu z-10 w-56 rounded-box bg-base-100 p-4 shadow">
          <form ref={formRef} action={handleSubmit} className="space-y-4">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="scope" value={scope} />

            <fieldset className="fieldset">
              <label className="fieldset-legend font-medium text-sm" htmlFor="vehicle-pass-status">
                Vehicle Pass
              </label>
              <select
                id="vehicle-pass-status"
                name="status"
                defaultValue={currentStatus ?? ""}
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

            {error && (
              <div className="rounded bg-error/10 p-2 text-error text-sm" role="alert">
                {error}
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="primary" size="sm" className="flex-1" type="submit" loading={isPending}>
                {isPending ? "Saving..." : "Save"}
              </Button>
              <Button variant="ghost" size="sm" type="button" onClick={() => setIsOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
