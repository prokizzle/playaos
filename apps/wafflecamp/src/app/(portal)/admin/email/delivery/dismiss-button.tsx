"use client";

import type { JSX } from "react";
import { useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface DismissEmailButtonActions {
  dismissQueuedEmail: (emailLogId: string) => Promise<Result<void>>;
}

interface DismissEmailButtonProps {
  emailLogId: string;
  actions: DismissEmailButtonActions;
}

export const DismissEmailButton = ({ emailLogId, actions }: DismissEmailButtonProps): JSX.Element => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDismiss = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await actions.dismissQueuedEmail(emailLogId);
      if (result && !result.success) {
        setError(result.error ?? "Dismiss failed");
      }
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "dismissQueuedEmail" });
      setError("Dismiss failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        aria-label={loading ? "Dismissing email" : "Dismiss email"}
        className="btn btn-ghost btn-xs text-base-content/50"
        onClick={handleDismiss}
        disabled={loading}
      >
        {loading ? <span className="loading loading-spinner loading-xs" /> : "Dismiss"}
      </button>
      {error && (
        <span className="max-w-[14rem] text-right text-error text-xs" title={error}>
          {error}
        </span>
      )}
    </div>
  );
};
