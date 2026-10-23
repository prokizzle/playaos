"use client";

import type { JSX } from "react";
import { useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface RetryEmailButtonActions {
  retryEmail: (emailLogId: string) => Promise<Result<void>>;
}

interface RetryEmailButtonProps {
  emailLogId: string;
  actions: RetryEmailButtonActions;
}

export const RetryEmailButton = ({ emailLogId, actions }: RetryEmailButtonProps): JSX.Element => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRetry = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await actions.retryEmail(emailLogId);
      if (result && !result.success) {
        setError(result.error ?? "Retry failed");
      }
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "retryEmail" });
      setError("Retry failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn btn-ghost btn-xs text-warning" onClick={handleRetry} disabled={loading}>
        {loading ? <span className="loading loading-spinner loading-xs" /> : "Retry"}
      </button>
      {error && (
        <span className="max-w-[14rem] text-right text-error text-xs" title={error}>
          {error}
        </span>
      )}
    </div>
  );
};
