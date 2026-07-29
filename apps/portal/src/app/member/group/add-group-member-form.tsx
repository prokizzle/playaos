"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { UserPlus } from "lucide-react";

import type { AddGroupMemberResult } from "./actions";

interface AddGroupMemberFormProps {
  action: (formData: FormData) => Promise<AddGroupMemberResult>;
}

/**
 * Leader "add a member to my group" form (PLA-970). Submits to the server action, which does the
 * authz (leader-of-group) and the invite. Surfaces the action's user-safe error and says whether
 * an invite actually went out, so a leader isn't left guessing whether the person was emailed.
 */
export function AddGroupMemberForm({ action }: AddGroupMemberFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const form = event.currentTarget;
    const formData = new FormData(form);

    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result.success) {
          setNotice(
            result.invited ? "Member added — invite email sent." : "Member added to your group. No invite sent.",
          );
          form.reset();
          router.refresh();
        } else {
          setError(result.error ?? "Couldn't add that member.");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="alert alert-success text-sm">
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="group-first-name">
            First name
          </label>
          <input
            id="group-first-name"
            name="first_name"
            type="text"
            required
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="group-last-name">
            Last name
          </label>
          <input
            id="group-last-name"
            name="last_name"
            type="text"
            required
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
      </div>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="group-email">
          Email (optional)
        </label>
        <span className="fieldset-label text-base-content/60 text-xs">
          Leave blank for someone with no email — they'll still count for meals, shelter and headcounts.
        </span>
        <input
          id="group-email"
          name="email"
          type="email"
          disabled={isPending}
          className="input input-bordered w-full"
        />
        <p className="text-base-content/60 text-xs">
          They'll get an invite to finish setting up their own account. Already a camp member? They're just linked to
          your group — no duplicate, no second invite.
        </p>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="group-phone">
          Phone (optional)
        </label>
        <input id="group-phone" name="phone" type="tel" disabled={isPending} className="input input-bordered w-full" />
      </fieldset>

      <label className="label cursor-pointer justify-start gap-2">
        <input
          type="checkbox"
          name="send_invite"
          value="true"
          defaultChecked
          disabled={isPending}
          className="checkbox checkbox-sm"
        />
        <span className="label-text">
          Email them an invite to create an account
          <span className="block text-base-content/60 text-xs">
            Leave unchecked for someone who won't log in — they stay on the roster and you can invite them later.
          </span>
        </span>
      </label>

      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={isPending} disabled={isPending}>
          <UserPlus className="h-4 w-4" />
          Add member
        </Button>
      </div>
    </form>
  );
}
