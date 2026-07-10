"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { ScholarshipReconcileResult } from "@playa-os/portal-data/services/scholarship-sync";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { RefreshCw } from "lucide-react";

/**
 * Admin "Refresh from Givebutter" control (PLA-938). Runs the scholarship↔Givebutter reconcile and
 * shows a compact result banner (matched / re-created / Givebutter-only).
 */
export function RefreshFromGivebutterButton({ action }: { action: () => Promise<Result<ScholarshipReconcileResult>> }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<ScholarshipReconcileResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRefresh = () => {
    setError(null);
    setResult(null);
    startTransition(async () => {
      try {
        const res = await action();
        if (res.success) {
          setResult(res.data);
          router.refresh();
        } else {
          // Result.error is a user-safe string from withErrorHandling — surface it directly.
          setError(res.error || "Refresh failed");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="ghost" size="sm" loading={isPending} disabled={isPending} onClick={handleRefresh}>
        <RefreshCw className="h-4 w-4" />
        Refresh from Givebutter
      </Button>
      {result && (
        <span className="text-base-content/60 text-xs">
          {result.matched} matched · {result.created} re-created · {result.orphansInGivebutter} Givebutter-only
        </span>
      )}
      {error && <span className="text-error text-xs">{error}</span>}
    </div>
  );
}
