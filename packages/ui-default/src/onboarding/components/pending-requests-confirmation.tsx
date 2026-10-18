"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Loader2 } from "lucide-react";

import type { PendingPayerRequest, ShelterWizardActions } from "../shelter-wizard.types";

interface PendingRequestsConfirmationProps {
  requests: PendingPayerRequest[];
  shelterId: string;
  onComplete: () => void | Promise<void>;
  resolvePendingPayerRequests: ShelterWizardActions["resolvePendingPayerRequests"];
}

export function PendingRequestsConfirmation({
  requests,
  shelterId,
  onComplete,
  resolvePendingPayerRequests,
}: PendingRequestsConfirmationProps): JSX.Element {
  const [decisions, setDecisions] = useState<Record<string, boolean>>(
    Object.fromEntries(requests.map((r) => [r.assignmentId, true])),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);

    try {
      if (!resolved) {
        const result = await resolvePendingPayerRequests(
          shelterId,
          requests.map((r) => ({ assignmentId: r.assignmentId, approved: decisions[r.assignmentId] ?? false })),
        );
        if (!result.success) {
          setError(result.error ?? "Something went wrong.");
          return;
        }
        setResolved(true);
      }
      await onComplete();
    } catch {
      setError("Progress could not be refreshed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <div>
          <h1 className="font-bold text-2xl">Pending Shelter Requests</h1>
          <p className="mt-2 text-base-content/60">These members want to join your RV. Confirm or decline each one.</p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.assignmentId} className="flex items-center justify-between rounded-box bg-base-200 p-3">
              <span className="font-medium">{r.name}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDecisions((prev) => ({ ...prev, [r.assignmentId]: true }))}
                  className={`btn btn-sm ${decisions[r.assignmentId] ? "btn-success" : "btn-ghost"}`}
                  disabled={isSubmitting || resolved}
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setDecisions((prev) => ({ ...prev, [r.assignmentId]: false }))}
                  className={`btn btn-sm ${!decisions[r.assignmentId] ? "btn-error" : "btn-ghost"}`}
                  disabled={isSubmitting || resolved}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>

        <button type="button" onClick={handleSubmit} disabled={isSubmitting} className="btn btn-primary w-full">
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving…
            </>
          ) : (
            "Confirm & Continue"
          )}
        </button>
      </div>
    </div>
  );
}
