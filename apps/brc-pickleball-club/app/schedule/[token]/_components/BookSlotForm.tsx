"use client";

import { useActionState, useState } from "react";
import { book } from "../actions";

export function BookSlotForm({
  token,
  startsAt,
  endsAt,
}: {
  token: string;
  startsAt: string;
  endsAt: string;
}) {
  const [open, setOpen] = useState(false);
  const [bookState, bookAction, bookPending] = useActionState(book, { ok: false, reason: "" });

  const date = new Date(startsAt);
  const label = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const time = `${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} – ${new Date(endsAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium text-sm">{label}</p>
            <p className="text-sm text-base-content/60">{time}</p>
          </div>
          {!open && (
            <button type="button" onClick={() => setOpen(true)} className="btn btn-primary btn-xs">
              Book
            </button>
          )}
        </div>

        {bookState.ok ? (
          <p className="text-success text-sm font-medium">✓ Booked</p>
        ) : open ? (
          <form action={bookAction} className="mt-3 space-y-2">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="slotUtcStart" value={startsAt} />
            <input type="text" name="name" required placeholder="Your name" className="input input-bordered input-sm w-full" />
            <input type="email" name="email" required placeholder="Your email" className="input input-bordered input-sm w-full" />
            <div className="flex gap-2">
              <button type="submit" disabled={bookPending} className="btn btn-primary btn-xs">
                {bookPending ? "Booking…" : "Confirm"}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-xs">
                Cancel
              </button>
            </div>
            {bookState.reason && <p className="text-error text-xs">{bookState.reason}</p>}
          </form>
        ) : null}
      </div>
    </div>
  );
}
