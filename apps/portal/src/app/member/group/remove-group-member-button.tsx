"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { GroupLifecycleResult } from "./actions";

interface Props {
  targetProfileId: string;
  memberLabel: string;
  action: (formData: FormData) => Promise<GroupLifecycleResult>;
}

/**
 * Leader removes a member from their group (PLA-976).
 *
 * Confirmed rather than immediate: removal ends the leader's ability to manage that
 * person, and the member must rejoin themselves afterwards — a re-add is deliberately
 * blocked so a removal can't be silently reversed.
 */
export function RemoveGroupMemberButton({ targetProfileId, memberLabel, action }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRemove = () => {
    setError(null);
    const formData = new FormData();
    formData.set("target_profile_id", targetProfileId);

    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result.success) {
          setConfirming(false);
          router.refresh();
        } else {
          setError(result.error ?? "Couldn't remove that member.");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  if (!confirming) {
    return (
      <div className="space-y-1">
        {error ? (
          <p role="alert" className="text-error text-xs">
            {error}
          </p>
        ) : null}
        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          Remove from group
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-base-content/70 text-sm">
        Remove {memberLabel}? They'll stay in the camp, but you won't be able to manage their details or shifts. You
        can't add them back — rejoining is their own action.
      </p>
      {error ? (
        <p role="alert" className="text-error text-xs">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" variant="ghost" size="sm" loading={isPending} disabled={isPending} onClick={handleRemove}>
          Yes, remove
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
