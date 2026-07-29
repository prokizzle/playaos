"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Mail } from "lucide-react";

import type { AddGroupMemberResult } from "./actions";

interface Props {
  targetProfileId: string;
  /** Whether an invite already went out — changes the label to a re-send. */
  alreadyInvited: boolean;
  /** A member with no email address cannot be invited (PLA-975). */
  canInvite: boolean;
  action: (formData: FormData) => Promise<AddGroupMemberResult>;
}

/**
 * Send (or re-send) the account invite for one group member (PLA-975).
 *
 * Adding a member no longer implies emailing them, so this is how a leader invites
 * someone later — when the person decides they do want an account after all.
 */
export function InviteGroupMemberButton({ targetProfileId, alreadyInvited, canInvite, action }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  if (!canInvite) {
    return <span className="text-base-content/50 text-xs">No email on file</span>;
  }

  const handleClick = () => {
    setMessage(null);
    const formData = new FormData();
    formData.set("target_profile_id", targetProfileId);

    startTransition(async () => {
      try {
        const result = await action(formData);
        // The leader explicitly asked to send this, so a failure is surfaced rather
        // than swallowed the way the best-effort invite on the add path is.
        setMessage(result.success ? "Invite sent." : (result.error ?? "Couldn't send the invite."));
        if (result.success) router.refresh();
      } catch {
        setMessage("Couldn't reach the server. Try again.");
      }
    });
  };

  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="ghost" size="sm" loading={isPending} disabled={isPending} onClick={handleClick}>
        <Mail className="h-3.5 w-3.5" />
        {alreadyInvited ? "Re-send invite" : "Invite"}
      </Button>
      {message ? <span className="text-base-content/60 text-xs">{message}</span> : null}
    </div>
  );
}
