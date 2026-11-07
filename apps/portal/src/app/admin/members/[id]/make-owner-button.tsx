"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

interface MakeOwnerButtonProps {
  shelterId: string;
  memberId: string;
  /** The member already owns the shelter: no button, but a pending fee warning stays on screen. */
  isOwner?: boolean;
  // Action is passed as a prop (not bound) so tests can inject a vi.fn() and
  // the server-action signature stays stable.
  action: (
    shelterId: string,
    newOwnerUserId: string,
  ) => Promise<{ success: boolean; error?: string; data?: { feeSyncMessage?: string } }>;
}

export function MakeOwnerButton({ shelterId, memberId, isOwner = false, action }: MakeOwnerButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A saved transfer can still need a manual fee fix (an event shelter's RV add-on fee is not moved).
  const [warning, setWarning] = useState<string | null>(null);

  const handleClick = () => {
    setError(null);
    setWarning(null);
    startTransition(async () => {
      try {
        const result = await action(shelterId, memberId);
        if (!result.success) {
          setError(result.error ?? "Unknown error.");
          return;
        }
        // The action's cache invalidation re-renders this member as the owner. The panel keeps this
        // component mounted (isOwner hides only the button), so the warning stays until dismissed.
        if (result.data?.feeSyncMessage) {
          setWarning(result.data.feeSyncMessage);
          return;
        }
        router.refresh();
      } catch {
        setError("Unknown error.");
      }
    });
  };

  if (isOwner && !warning && !error) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      {isOwner ? null : (
        <Button
          variant="outline"
          size="sm"
          type="button"
          disabled={isPending || warning !== null}
          onClick={handleClick}
        >
          {isPending ? "Saving…" : "Make Owner"}
        </Button>
      )}
      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
      {warning ? (
        <div className="alert alert-warning alert-sm" role="alert">
          <span>{warning}</span>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => {
              setWarning(null);
              router.refresh();
            }}
          >
            Dismiss
          </Button>
        </div>
      ) : null}
    </div>
  );
}
