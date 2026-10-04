"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { GroupLifecycleResult } from "./actions";

interface Props {
  action: () => Promise<GroupLifecycleResult>;
}

/**
 * A member opts out of leader management (PLA-976).
 *
 * Deliberately two-step rather than an immediate action: leaving revokes the leader's
 * ability to manage this member's details and shifts, and the member may not realise
 * their leader has been maintaining them. A confirm avoids doing that on a stray click.
 *
 * Not a `window.confirm` — a native dialog blocks the event loop and cannot explain
 * consequences.
 */
export function LeaveGroupButton({ action }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLeave = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.success) {
          setConfirming(false);
          router.refresh();
        } else {
          setError(result.error ?? "Couldn't leave the group.");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  if (!confirming) {
    return (
      <div className="space-y-2">
        {error ? (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        ) : null}
        <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
          Leave this group
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-base-content/70 text-sm">
        Your group leader will no longer be able to update your details or sign you up for shifts. You'll stay in the
        camp, and you can manage everything yourself.
      </p>
      {error ? (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" variant="ghost" loading={isPending} disabled={isPending} onClick={handleLeave}>
          Yes, leave the group
        </Button>
        <Button type="button" variant="ghost" disabled={isPending} onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
