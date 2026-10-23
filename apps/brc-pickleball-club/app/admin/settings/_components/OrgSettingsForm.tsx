"use client";

import { useActionState } from "react";
import { updateOrg } from "../actions";

type State = { ok: true; reason?: string } | { ok: false; reason: string };

const INITIAL: State = { ok: false, reason: "" };

export function OrgSettingsForm({
  defaults,
}: {
  defaults: { name: string; tagline: string; description: string; logoUrl: string };
}) {
  const [state, action, pending] = useActionState(updateOrg, INITIAL);

  return (
    <form action={action} className="mt-3 space-y-3">
      <label className="form-control">
        <span className="label-text text-sm font-medium">Camp name</span>
        <input type="text" name="name" defaultValue={defaults.name}
          className="input input-bordered input-sm w-full max-w-xs" />
      </label>
      <label className="form-control">
        <span className="label-text text-sm font-medium">Tagline</span>
        <input type="text" name="tagline" defaultValue={defaults.tagline}
          className="input input-bordered input-sm w-full max-w-xs" />
      </label>
      <label className="form-control">
        <span className="label-text text-sm font-medium">Description</span>
        <textarea name="description" rows={3} defaultValue={defaults.description}
          className="textarea textarea-bordered textarea-sm w-full max-w-xs" />
      </label>
      <label className="form-control">
        <span className="label-text text-sm font-medium">Logo URL</span>
        <input type="text" name="logoUrl" defaultValue={defaults.logoUrl}
          className="input input-bordered input-sm w-full max-w-xs" />
      </label>
      <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
        {pending ? "Saving…" : "Save settings"}
      </button>
      {state.ok && <p className="text-success text-xs">Saved.</p>}
      {state.reason && <p className="text-error text-xs">{state.reason}</p>}
    </form>
  );
}
