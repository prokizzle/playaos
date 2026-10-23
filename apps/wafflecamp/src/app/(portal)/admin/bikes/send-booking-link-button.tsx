"use client";

import { useState } from "react";

import { Check, Loader2, Mail } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface SendBookingLinkActions {
  sendBikeBookingLink: (userId: string) => Promise<Result<{ sent: true }>>;
}

interface SendBookingLinkButtonProps {
  member: { userId: string; email: string | null };
  actions: SendBookingLinkActions;
}

/**
 * Emails an interested member a link to book their own bike. Replaces the old
 * admin "create a checkout link" flow: DustJunkie now collects billing + waiver
 * acceptance from the member directly, so the member must complete the booking
 * themselves rather than an admin reserving on their behalf.
 */
export function SendBookingLinkButton({ member, actions }: SendBookingLinkButtonProps) {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const disabled = !member.email || pending || sent;

  const send = async () => {
    if (disabled) return;
    setPending(true);
    setError(null);
    try {
      const result = await actions.sendBikeBookingLink(member.userId);
      if (result.success) {
        setSent(true);
      } else {
        setError(result.error || "Couldn't send the booking link. Try again.");
      }
    } catch {
      setError("Something went wrong sending the link. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={send}
        disabled={disabled}
        title={member.email ? undefined : "No email on file"}
        className="btn btn-outline btn-xs"
      >
        {pending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : sent ? (
          <Check className="h-3 w-3" />
        ) : (
          <Mail className="h-3 w-3" />
        )}
        {sent ? "Link sent" : "Send booking link"}
      </button>
      {error && <span className="text-error text-xs">{error}</span>}
    </div>
  );
}
