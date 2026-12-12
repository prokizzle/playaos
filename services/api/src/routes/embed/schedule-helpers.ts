import { bookingConflictCode } from "@playa-os/portal-data/scheduling/bookings";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { z } from "zod";

import { isEventReadOnlyError } from "../../middleware/event-read-only";

export const bookSchema = z.object({
  slotUtcStart: z.string().datetime(),
  name: z.string().min(1),
  email: z.string().email(),
  interviewerId: z.string().uuid().optional(),
  timezone: z.string().optional(),
});

export const rescheduleSchema = z.object({
  slotUtcStart: z.string().datetime(),
  interviewerId: z.string().uuid().optional(),
  timezone: z.string().optional(),
});

/** A taken slot keeps its 400; a lost reschedule race or a second booking is a 409. */
const CONFLICT_STATUS = { slot_taken: 400, booking_changed: 409, already_booked: 409, not_bookable: 409 } as const;

export function classifyBookingError(
  err: unknown,
  fallback: string,
): { error: string; code: string; status: 400 | 403 | 404 | 409 | 500 } {
  // An archived event is refused inside the booking transaction (ADR-132, playa-0i3qp.11.2.39).
  if (isEventReadOnlyError(err)) {
    const error = err instanceof Error && err.message ? err.message : EventReadOnlyError.MESSAGE;
    return { error, code: "event_read_only", status: 403 };
  }
  const message = err instanceof Error ? err.message : fallback;
  // The booking layer's own refusals carry a stable code (playa-0i3qp.11.2.39 review).
  const conflict = bookingConflictCode(err);
  if (conflict) return { error: message, code: conflict, status: CONFLICT_STATUS[conflict] };
  if (message.includes("not found")) return { error: message, code: "not_found", status: 404 };
  return { error: message, code: "server_error", status: 500 };
}
