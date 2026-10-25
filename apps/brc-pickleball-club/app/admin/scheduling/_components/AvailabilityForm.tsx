"use client";

import type { SchedulingAvailability } from "@playaos/api-client";
import { useActionState, useState } from "react";
import { toAvailabilityMinute } from "@/lib/playaos/scheduling-time";
import { saveAvailability } from "../actions";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Row = { id: number; day: number; start: string; end: string; timezone: string };

// Stable ID generator — resets per module lifetime (not per render).
let _nextId = 1;
function nextId() {
  return _nextId++;
}

export function AvailabilityForm({ windows }: { windows: SchedulingAvailability[] }) {
  const [state, action, pending] = useActionState(saveAvailability, { ok: false, reason: "" });

  const unsupportedTimezone = windows.some((window) => window.timezone !== "America/Los_Angeles");
  const unsupportedPrecision = windows.some(
    (window) => toAvailabilityMinute(window.startTime) === null || toAvailabilityMinute(window.endTime) === null,
  );
  const disabled = pending || unsupportedTimezone || unsupportedPrecision;
  const [rows, setRows] = useState<Row[]>(() =>
    windows.map((window) => ({
      id: nextId(),
      day: window.dayOfWeek,
      start: toAvailabilityMinute(window.startTime) ?? window.startTime,
      end: toAvailabilityMinute(window.endTime) ?? window.endTime,
      timezone: window.timezone,
    })),
  );

  function add() {
    setRows((prev) => [...prev, { id: nextId(), day: 1, start: "", end: "", timezone: "America/Los_Angeles" }]);
  }
  function remove(id: number) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <form action={action} className="mt-3 space-y-2">
      {unsupportedTimezone && (
        <p role="status">This schedule uses a timezone this editor cannot preserve. Availability is read-only.</p>
      )}
      {unsupportedPrecision && (
        <p role="status">This schedule uses seconds this editor cannot preserve. Availability is read-only.</p>
      )}
      {rows.map((r, i) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
          <select
            disabled={disabled}
            aria-label={`Day for window ${i + 1}`}
            name={`day-${i}`}
            value={r.day}
            onChange={(event) =>
              setRows((previous) =>
                previous.map((row) => (row.id === r.id ? { ...row, day: Number(event.target.value) } : row)),
              )
            }
            className="select select-bordered select-xs w-16"
          >
            {WEEKDAYS.map((d, n) => (
              <option key={d} value={n}>
                {d}
              </option>
            ))}
          </select>
          <input
            disabled={disabled}
            required
            aria-label={`Start of window ${i + 1}`}
            type="time"
            step={disabled ? "1" : "60"}
            name={`start-${i}`}
            value={r.start}
            onChange={(event) =>
              setRows((previous) =>
                previous.map((row) => (row.id === r.id ? { ...row, start: event.target.value } : row)),
              )
            }
            className="input input-bordered input-xs w-24"
          />
          <span className="text-court/40">–</span>
          <input
            disabled={disabled}
            required
            aria-label={`End of window ${i + 1}`}
            type="time"
            step={disabled ? "1" : "60"}
            name={`end-${i}`}
            value={r.end}
            onChange={(event) =>
              setRows((previous) =>
                previous.map((row) => (row.id === r.id ? { ...row, end: event.target.value } : row)),
              )
            }
            className="input input-bordered input-xs w-24"
          />
          <span className="text-xs">{r.timezone}</span>
          <button
            disabled={disabled}
            type="button"
            onClick={() => remove(r.id)}
            aria-label="Remove window"
            className="btn btn-ghost btn-xs text-error"
          >
            ✕
          </button>
        </div>
      ))}
      <button disabled={disabled} type="button" onClick={add} className="btn btn-ghost btn-xs text-sm">
        + Add window
      </button>
      <div className="pt-2">
        <button type="submit" disabled={disabled} className="btn btn-primary btn-xs">
          {pending ? "Saving…" : "Save availability"}
        </button>
      </div>
      {state.ok && <p className="text-success text-xs">Saved.</p>}
      {state.reason && <p className="text-error text-xs">{state.reason}</p>}
      {windows.length > 0 && <p className="text-court/40 text-xs">{windows.length} window(s) saved.</p>}
    </form>
  );
}
