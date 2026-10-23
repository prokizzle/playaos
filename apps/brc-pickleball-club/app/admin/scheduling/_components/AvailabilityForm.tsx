"use client";

import { useActionState, useState } from "react";
import { saveAvailability } from "../actions";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Row = { id: number; day: number; start: string; end: string };

// Stable ID generator — resets per module lifetime (not per render).
let _nextId = 1;
function nextId() { return _nextId++; }

export function AvailabilityForm({ count }: { count: number }) {
  const [state, action, pending] = useActionState(saveAvailability, { ok: false, reason: "" });

  // Note: the GET endpoint only returns a window count — not actual windows.
  // The form always starts with 2 empty defaults; replacing the full set on save.
  const [rows, setRows] = useState<Row[]>(() => [
    { id: nextId(), day: 1, start: "09:00", end: "17:00" },
    { id: nextId(), day: 2, start: "09:00", end: "17:00" },
  ]);

  function add() {
    setRows((prev) => [...prev, { id: nextId(), day: 1, start: "09:00", end: "17:00" }]);
  }
  function remove(id: number) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <form action={action} className="mt-3 space-y-2">
      {rows.map((r, i) => (
        <div key={r.id} className="flex items-center gap-2 text-sm">
          <select name={`day-${i}`} defaultValue={r.day} className="select select-bordered select-xs w-16">
            {WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}
          </select>
          <input type="time" name={`start-${i}`} defaultValue={r.start} className="input input-bordered input-xs w-24" />
          <span className="text-court/40">–</span>
          <input type="time" name={`end-${i}`} defaultValue={r.end} className="input input-bordered input-xs w-24" />
          <button type="button" onClick={() => remove(r.id)} aria-label="Remove window" className="btn btn-ghost btn-xs text-error">✕</button>
        </div>
      ))}
      <button type="button" onClick={add} className="btn btn-ghost btn-xs text-sm">+ Add window</button>
      <div className="pt-2">
        <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
          {pending ? "Saving…" : "Save availability"}
        </button>
      </div>
      {state.ok && <p className="text-success text-xs">Saved.</p>}
      {state.reason && <p className="text-error text-xs">{state.reason}</p>}
      {count > 0 && <p className="text-court/40 text-xs">{count} window(s) saved.</p>}
    </form>
  );
}
