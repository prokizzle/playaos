"use client";

import { useActionState } from "react";
import { generateBookingToken } from "../actions";

type State =
  | { ok: true; token?: string; url?: string; reason?: string }
  | { ok: false; reason: string; token?: string; url?: string };

const INITIAL: State = { ok: false, reason: "" };

export function BookingTokenForm({ links }: { links: { id: string; title: string }[] }) {
  const [state, action, pending] = useActionState(generateBookingToken, INITIAL);

  if (state.ok && state.url) {
    return (
      <div className="mt-3 space-y-2">
        <input
          aria-label="Generated booking link"
          type="text"
          readOnly
          value={state.url}
          className="input input-bordered input-sm w-full text-xs font-mono"
          onFocus={(e) => e.target.select()}
        />
        <p className="text-success text-xs">
          Booking link generated. Copy this URL into the applicant&apos;s invite email.
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn btn-ghost btn-xs">
          Generate another
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="mt-3 space-y-2">
      <input
        type="text"
        aria-label="Application ID"
        name="applicationId"
        required
        placeholder="Application ID"
        className="input input-bordered input-sm w-full max-w-xs"
      />
      <select
        aria-label="Booking link configuration"
        name="bookingLinkId"
        required
        disabled={pending}
        className="select select-bordered select-sm w-full"
      >
        <option value="">Select a configured booking link…</option>
        {links.map((link) => (
          <option key={link.id} value={link.id}>
            {link.title}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending || links.length === 0} className="btn btn-primary btn-xs">
        {pending ? "Generating…" : "Generate booking link"}
      </button>
      {state.reason && <p className="text-error text-xs">{state.reason}</p>}
    </form>
  );
}
