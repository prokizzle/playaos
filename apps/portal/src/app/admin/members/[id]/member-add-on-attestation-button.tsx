"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

type AttestationStatus = "purchased" | "refunded";

interface MemberAddOnAttestationButtonProps {
  memberId: string;
  addOnId: string;
  newStatus: AttestationStatus;
  label: string;
  // Action is passed as a prop (not bound) so the button can call it with the
  // canonical (memberId, addOnId, newStatus) signature directly — keeps the
  // server-action signature stable and lets tests inject a vi.fn().
  action: (
    memberId: string,
    addOnId: string,
    newStatus: AttestationStatus,
  ) => Promise<{ success: boolean; error?: string }>;
}

export function MemberAddOnAttestationButton({
  memberId,
  addOnId,
  newStatus,
  label,
  action,
}: MemberAddOnAttestationButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const variant = newStatus === "purchased" ? "primary" : "ghost";

  const handleClick = () => {
    setError(null);
    startTransition(async () => {
      const result = await action(memberId, addOnId, newStatus);
      if (!result.success) {
        setError(result.error ?? "Unknown error.");
        return;
      }
      // Server action already invalidated paths; nudge the router to re-render.
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant={variant} size="sm" type="button" disabled={isPending} onClick={handleClick}>
        {isPending ? "Saving…" : label}
      </Button>
      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
