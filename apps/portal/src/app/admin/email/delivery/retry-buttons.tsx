"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

// Minimal structural shape of the retry server actions' Result — keeps these
// buttons decoupled from the full Result<T> type and lets tests inject vi.fn().
type ActionResult = { success: boolean; error?: string };

interface RetryButtonProps {
  emailRetryId: string;
  // Passed as a prop (not bound) so tests can inject a vi.fn() and the
  // server-action signature stays canonical (emailRetryId).
  action: (emailRetryId: string) => Promise<ActionResult>;
}

export function RetryButton({ emailRetryId, action }: RetryButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleClick = () => {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const result = await action(emailRetryId);
      if (!result.success) {
        setError(result.error ?? "Retry failed.");
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" size="sm" type="button" disabled={isPending} onClick={handleClick}>
        {isPending ? "Retrying…" : "Retry"}
      </Button>
      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}

interface RetryAllButtonProps {
  action: () => Promise<ActionResult>;
}

export function RetryAllButton({ action }: RetryAllButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleClick = () => {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.success) {
        setError(result.error ?? "Bulk retry failed.");
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="primary" size="sm" type="button" disabled={isPending} onClick={handleClick}>
        {isPending ? "Retrying…" : "Retry all retryable"}
      </Button>
      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
