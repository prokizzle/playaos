"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

interface TicketStatusSelectProps {
  userId: string;
  currentStatus: string;
  currentConfirmation: string | null;
  statuses: readonly string[];
  statusLabels: Record<string, string>;
  /** Year passed in so the placeholder text matches the camp's operating
   *  year (V3 — don't pull from server clock at render time). */
  year: number;
  /** The scope token the page rendered (eventScopeToken); the action re-authorizes it. */
  scope: string;
  updateAction: (formData: FormData) => Promise<Result<void>>;
}

export function TicketStatusSelect({
  userId,
  currentStatus,
  currentConfirmation,
  statuses,
  statusLabels,
  year,
  scope,
  updateAction,
}: TicketStatusSelectProps) {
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
        <div className="dropdown-content menu z-10 w-72 rounded-box bg-base-100 p-4 shadow">
          <form ref={formRef} action={handleSubmit} className="space-y-4">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="scope" value={scope} />

            <fieldset className="fieldset">
              <label className="fieldset-legend font-medium text-sm" htmlFor="ticket-status">
                Ticket Status
              </label>
              <select
                id="ticket-status"
                name="status"
                defaultValue={currentStatus}
                className="select select-bordered select-sm w-full bg-base-200"
              >
                {/* Empty value represents "not set" so an unset row stays
                    unset on Save — without this option the select fell
                    through to the first concrete status and silently
                    promoted the member to "have_ticket". */}
                <option value="">Not Set</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend font-medium text-sm" htmlFor="ticket-confirmation">
                Confirmation #
              </label>
              <input
                id="ticket-confirmation"
                type="text"
                name="confirmationNumber"
                defaultValue={currentConfirmation || ""}
                placeholder={`e.g., BM${year}-12345`}
                className="input input-bordered input-sm w-full bg-base-200"
              />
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
