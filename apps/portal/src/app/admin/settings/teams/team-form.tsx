"use client";

import { useRef, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { Plus } from "lucide-react";

import { createTeam } from "./actions";

interface TeamFormProps {
  /** The event scope the page rendered (ADR-132); the team is filed under it, never a form year. */
  scopeToken: string;
}

export function TeamForm({ scopeToken }: TeamFormProps) {
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      const result = await createTeam(scopeToken, formData);
      if (result.success) {
        formRef.current?.reset();
      }
    });
  }

  return (
    <form ref={formRef} action={handleSubmit} className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title text-base">Create Team</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-team-name">
              Name
            </label>
            <input
              id="new-team-name"
              name="name"
              className="input input-bordered w-full bg-base-200"
              placeholder="e.g. Finance, Operations"
              required
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-team-desc">
              Description
            </label>
            <input
              id="new-team-desc"
              name="description"
              className="input input-bordered w-full bg-base-200"
              placeholder="Brief description"
            />
          </fieldset>
        </div>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="new-team-resp">
            Responsibilities
          </label>
          <textarea
            id="new-team-resp"
            name="responsibilities"
            className="textarea textarea-bordered w-full bg-base-200"
            placeholder="Key responsibilities for this team..."
            rows={2}
          />
        </fieldset>
        <div className="card-actions justify-end">
          <Button variant="primary" size="sm" className="gap-1" type="submit" loading={isPending}>
            {isPending ? <span className="loading loading-spinner loading-xs" /> : <Plus className="h-4 w-4" />}
            Create Team
          </Button>
        </div>
      </div>
    </form>
  );
}
