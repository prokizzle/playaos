import { db } from "@playa-os/db/client";
import { bookSlot, cancelBooking, rescheduleBooking } from "@playa-os/portal-data/scheduling/bookings";
import { computeAvailableSlots, getSlotParams } from "@playa-os/portal-data/scheduling/slots";
import { resolveToken } from "@playa-os/portal-data/scheduling/tokens";
import { Hono } from "hono";
import { z } from "zod";

const embedSchedule = new Hono();

// GET /schedule/:token — list available slots
embedSchedule.get("/:token", async (c) => {
  const token = c.req.param("token");
  const tokenRow = await resolveToken(db, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(db, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  const slots = await computeAvailableSlots(db, tokenRow.orgId, params);
  return c.json({ slots }, 200);
});

const bookSchema = z.object({
  slotUtcStart: z.string().datetime(),
  name: z.string().min(1),
  email: z.string().email(),
  interviewerId: z.string().uuid().optional(),
  timezone: z.string().optional(),
});

// POST /schedule/:token/book
embedSchedule.post("/:token/book", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = bookSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const token = c.req.param("token");
  const tokenRow = await resolveToken(db, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(db, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  try {
    const result = await bookSlot(db, token, params.durationMinutes * 60 * 1000, parsed.data);
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Booking failed";
    if (message.includes("Slot already booked")) return c.json({ error: message, code: "slot_taken" }, 400);
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

// POST /schedule/:token/cancel
embedSchedule.post("/:token/cancel", async (c) => {
  try {
    const result = await cancelBooking(db, c.req.param("token"));
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Cancel failed";
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

const rescheduleSchema = z.object({
  slotUtcStart: z.string().datetime(),
  interviewerId: z.string().uuid().optional(),
  timezone: z.string().optional(),
});

// POST /schedule/:token/reschedule
embedSchedule.post("/:token/reschedule", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = rescheduleSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const token = c.req.param("token");
  const tokenRow = await resolveToken(db, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(db, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  try {
    const result = await rescheduleBooking(db, token, params.durationMinutes * 60 * 1000, parsed.data.slotUtcStart);
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reschedule failed";
    if (message.includes("slot")) return c.json({ error: message, code: "slot_taken" }, 400);
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

export { embedSchedule };
