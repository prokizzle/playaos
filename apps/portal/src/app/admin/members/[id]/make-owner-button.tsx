"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

interface MakeOwnerButtonProps {
  shelterId: string;
  memberId: string;
  // Action is passed as a prop (not bound) so tests can inject a vi.fn() and
  // the server-action signature stays stable.
  action: (shelterId: string, newOwnerUserId: string) => Promise<{ success: boolean; error?: string }>;
}

export function MakeOwnerButton({ shelterId, memberId, action }: MakeOwnerButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleClick = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action(shelterId, memberId);
        if (!result.success) {
          setError(result.error ?? "Unknown error.");
          return;
        }
        router.refresh();
      } catch {
        setError("Unknown error.");
      }
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" size="sm" type="button" disabled={isPending} onClick={handleClick}>
        {isPending ? "Saving…" : "Make Owner"}
      </Button>
      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
