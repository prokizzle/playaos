"use client";

import { useActionState } from "react";
import { sendAnnouncement } from "../actions";
import type { AnnounceResult } from "../form-state";

const INITIAL: AnnounceResult = { status: "idle" };

export function AnnounceForm() {
  const [state, action, pending] = useActionState(sendAnnouncement, INITIAL);

  if (state.status === "unconfirmed") {
    return (
      <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-6" aria-label="Delivery receipt">
        <h2 className="font-semibold text-lg">Delivery could not be confirmed</h2>
        <p>
          Some members may have received this message. Verify delivery with your camp organizers before composing
          another announcement.
        </p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.location.reload()}>
          Compose a new announcement
        </button>
      </section>
    );
  }
  if (state.status === "partial") {
    return (
      <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-6" aria-label="Delivery receipt">
        <h2 className="font-semibold text-lg">Delivery incomplete</h2>
        <p>
          {state.sent} of {state.total} recipients sent. Some members may have received this message.
        </p>
        <p>
          Delivery failures and provider availability are not reported individually. Verify delivery with your camp
          organizers before composing another announcement.
        </p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.location.reload()}>
          Compose a new announcement
        </button>
      </section>
    );
  }
  if (state.status === "success") {
    return (
      <div className="rounded-lg border border-green/20 bg-green/5 p-6">
        <h2 className="font-semibold text-green-700 text-lg">
          {state.dryRun ? "Dry run: " : "Sent to "}
          {state.dryRun ? state.recipients.length : state.sent} recipient
          {(state.dryRun ? state.recipients.length : state.sent) === 1 ? "" : "s"}
        </h2>
        {state.recipients?.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-sm text-court/70">
            {state.recipients.map((r) => (
              <li key={r.email}>
                {r.name ?? "—"} &lt;{r.email}&gt;
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={() => window.location.reload()} className="btn btn-ghost btn-sm mt-4">
          Send another
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="max-w-lg space-y-4">
      <label className="form-control">
        <span className="label-text text-sm font-medium">Subject</span>
        <input
          type="text"
          name="subject"
          required
          className="input input-bordered input-sm w-full"
          placeholder="Build week starts Saturday…"
        />
      </label>

      <label className="form-control">
        <span className="label-text text-sm font-medium">Body</span>
        <textarea
          name="body"
          rows={8}
          required
          className="textarea textarea-bordered textarea-sm w-full font-mono text-sm"
          placeholder="Hey campers, …"
        />
      </label>

      <details className="text-sm">
        <summary className="cursor-pointer text-court/50 hover:text-court">Filters (optional)</summary>
        <div className="mt-2 grid grid-cols-2 gap-3 rounded border border-base-300 bg-base-200/50 p-3">
          <label className="form-control">
            <span className="label-text text-xs">Role</span>
            <select name="roleFilter" className="select select-bordered select-sm w-full">
              <option value="">All</option>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <label className="form-control">
            <span className="label-text text-xs">Status</span>
            <select name="statusFilter" className="select select-bordered select-sm w-full">
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
            </select>
          </label>
        </div>
      </details>

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" name="dryRun" className="checkbox checkbox-sm" />
        <span className="label-text">Dry run (preview without sending)</span>
      </label>

      {state.status === "error" && <p className="text-error text-sm">{state.reason}</p>}

      <button type="submit" disabled={pending} className="btn btn-primary btn-sm">
        {pending ? "Sending…" : "Send announcement"}
      </button>
    </form>
  );
}
