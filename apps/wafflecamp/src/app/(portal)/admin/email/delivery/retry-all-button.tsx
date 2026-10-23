"use client";

import type { JSX } from "react";
import { useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface RetryAllButtonActions {
  retryAllFailed: () => Promise<Result<{ retried: number; skipped: number }>>;
}

interface RetryAllButtonProps {
  actions: RetryAllButtonActions;
  totalRetryable: number;
}

export function RetryAllButton({ actions, totalRetryable }: RetryAllButtonProps): JSX.Element {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const handleRetryAll = async (): Promise<void> => {
    setLoading(true);
    setMessage(null);
    try {
      const result = await actions.retryAllFailed();
      if (result && !result.success) {
        setMessage({ text: result.error ?? "Retry failed", isError: true });
      } else if (result?.data) {
        const { retried, skipped } = result.data;
        setMessage({
          text: retried === 0 ? "Nothing to retry" : `${retried} retried${skipped > 0 ? `, ${skipped} skipped` : ""}`,
          isError: false,
        });
      }
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "retryAllFailed" });
      setMessage({ text: "Retry failed", isError: true });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn btn-warning btn-sm" onClick={handleRetryAll} disabled={loading}>
        {loading ? <span className="loading loading-spinner loading-xs" /> : `Retry All (${totalRetryable})`}
      </button>
      {message && (
        <div role="alert" className={`alert ${message.isError ? "alert-error" : "alert-success"} py-1 text-xs`}>
          {message.text}
        </div>
      )}
    </div>
  );
}
