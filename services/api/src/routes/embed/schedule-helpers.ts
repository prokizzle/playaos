import { z } from "zod";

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

export function classifyBookingError(
  err: unknown,
  fallback: string,
): { error: string; code: string; status: 400 | 404 | 500 } {
  const message = err instanceof Error ? err.message : fallback;
  if (message.includes("Slot already booked")) {
    return { error: message, code: "slot_taken", status: 400 };
  }
  if (message.includes("not found")) return { error: message, code: "not_found", status: 404 };
  return { error: message, code: "server_error", status: 500 };
}
