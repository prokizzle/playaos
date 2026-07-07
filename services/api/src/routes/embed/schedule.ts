import { dbAdmin } from "@playa-os/db/client";
import { bookSlot, cancelBooking, rescheduleBooking } from "@playa-os/portal-data/scheduling/bookings";
import { computeAvailableSlots, getSlotParams } from "@playa-os/portal-data/scheduling/slots";
import { resolveToken } from "@playa-os/portal-data/scheduling/tokens";
import { Hono } from "hono";

import { bookSchema, classifyBookingError, rescheduleSchema } from "./schedule-helpers";

const embedSchedule = new Hono();

// GET /schedule/:token — list available slots
embedSchedule.get("/:token", async (c) => {
  const token = c.req.param("token");
  const tokenRow = await resolveToken(dbAdmin, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(dbAdmin, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  const slots = await computeAvailableSlots(dbAdmin, tokenRow.orgId, params);
  return c.json({ slots }, 200);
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
  const tokenRow = await resolveToken(dbAdmin, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(dbAdmin, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  try {
    const result = await bookSlot(dbAdmin, token, params.durationMinutes * 60 * 1000, parsed.data);
    return c.json(result, 200);
  } catch (err) {
    const result = classifyBookingError(err, "Booking failed");
    return c.json({ error: result.error, code: result.code }, result.status);
  }
});

// POST /schedule/:token/cancel
embedSchedule.post("/:token/cancel", async (c) => {
  try {
    const result = await cancelBooking(dbAdmin, c.req.param("token"));
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Cancel failed";
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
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
  const tokenRow = await resolveToken(dbAdmin, token);
  if (!tokenRow) return c.json({ error: "Booking link not found or expired", code: "not_found" }, 404);

  const params = await getSlotParams(dbAdmin, tokenRow.bookingLinkId);
  if (!params) return c.json({ error: "Booking link is inactive", code: "not_found" }, 404);

  try {
    const result = await rescheduleBooking(
      dbAdmin,
      token,
      params.durationMinutes * 60 * 1000,
      parsed.data.slotUtcStart,
    );
    return c.json(result, 200);
  } catch (err) {
    const result = classifyBookingError(err, "Reschedule failed");
    return c.json({ error: result.error, code: result.code }, result.status);
  }
});

export { embedSchedule };
