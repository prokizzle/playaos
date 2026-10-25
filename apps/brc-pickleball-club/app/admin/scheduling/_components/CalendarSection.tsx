"use client";

import { useActionState } from "react";
import { connectCalendar, removeCalendar } from "../actions";

type CalState = { ok: true; calendars?: unknown[]; selected?: string; reason?: string } | { ok: false; reason: string };

const INITIAL: CalState = { ok: false, reason: "" };

export function CalendarSection({
  connected,
  calendars,
  oauthConnected,
}: {
  connected: { calendarId?: string; name?: string } | null;
  calendars: { id: string; summary: string }[];
  oauthConnected: boolean;
}) {
  const [connectState, connectAction, connectPending] = useActionState(connectCalendar, INITIAL);
  const [removeState, removeAction, removePending] = useActionState(removeCalendar, INITIAL);

  if (connected) {
    return (
      <div className="mt-3">
        <p className="text-sm">
          Calendar sync configured
          {connected.name || connected.calendarId ? ` for ${connected.name ?? connected.calendarId}` : ""}.
        </p>
        {!oauthConnected && (
          <p role="status">
            Google authorization is missing. Sync cannot run until authorization is restored. You can still disconnect
            this configuration.
          </p>
        )}
        <form action={removeAction} className="mt-1">
          <button type="submit" disabled={removePending} className="btn btn-ghost btn-xs text-error">
            {removePending ? "…" : "Disconnect"}
          </button>
        </form>
        {removeState.reason && <p className="text-error text-xs">{removeState.reason}</p>}
      </div>
    );
  }

  return (
    <div className="mt-3">
      {calendars.length > 0 ? (
        <form action={connectAction} className="space-y-2">
          <select
            name="calendarId"
            required
            aria-label="Select Google Calendar"
            className="select select-bordered select-xs w-full max-w-xs"
          >
            <option value="">Select a calendar…</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.summary}
              </option>
            ))}
          </select>
          <button type="submit" disabled={connectPending} className="btn btn-primary btn-xs">
            {connectPending ? "Connecting…" : "Connect calendar"}
          </button>
          {connectState.reason && <p className="text-error text-xs">{connectState.reason}</p>}
        </form>
      ) : (
        <p className="text-xs text-court/40">
          No selectable calendars are available for your connected Google account.
        </p>
      )}
    </div>
  );
}
