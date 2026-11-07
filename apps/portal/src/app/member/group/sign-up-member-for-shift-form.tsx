"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button, Field, Select } from "@playaos/ui-kit";

import type { SignUpGroupMemberResult } from "./actions";

export interface OpenShiftOption {
  id: string;
  label: string;
  /** Remaining slots, or null when the shift has no cap. */
  slotsLeft: number | null;
}

interface Props {
  targetProfileId: string;
  memberLabel: string;
  openShifts: OpenShiftOption[];
  /** The rendered scope (ADR-132); the action re-authorizes it and signs up within it. */
  scopeToken: string;
  action: (formData: FormData) => Promise<SignUpGroupMemberResult>;
}

/**
 * Leader signs one group member up for a shift (PLA-972).
 *
 * The picker only lists shifts with room, but that is an affordance rather than a
 * guard — the server re-checks capacity, the member's attendance window, their active
 * status, and duplicates against the TARGET before writing anything.
 */
export function SignUpMemberForShiftForm({ targetProfileId, memberLabel, openShifts, scopeToken, action }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  if (openShifts.length === 0) {
    return <p className="text-base-content/60 text-sm">No open shifts to assign right now.</p>;
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    setIsError(false);
    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("target_profile_id", targetProfileId);

    startTransition(async () => {
      try {
        const result = await action(formData);
        setIsError(!result.success);
        // Eligibility failures are actionable ("this shift is full", "outside the
        // member's attendance dates"), so show the server's reason rather than a
        // generic message — the leader can then pick a different shift.
        setMessage(result.success ? `Signed ${memberLabel} up.` : (result.error ?? "Couldn't sign them up."));
        if (result.success) {
          form.reset();
          router.refresh();
        }
      } catch {
        setIsError(true);
        setMessage("Couldn't reach the server. Try again.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="scope_token" value={scopeToken} />
      <Field htmlFor={`shift-${targetProfileId}`} label="Sign up for a shift">
        <Select id={`shift-${targetProfileId}`} name="shift_id" required disabled={isPending}>
          <option value="">Select a shift…</option>
          {openShifts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
              {s.slotsLeft !== null ? ` — ${s.slotsLeft} left` : ""}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" variant="ghost" loading={isPending} disabled={isPending}>
        Sign up
      </Button>
      {message ? (
        <span
          role={isError ? "alert" : "status"}
          className={isError ? "text-error text-xs" : "text-base-content/60 text-xs"}
        >
          {message}
        </span>
      ) : null}
    </form>
  );
}
