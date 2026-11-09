import { BookingConflictError } from "@playa-os/portal-data/scheduling/bookings";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { describe, expect, it } from "vitest";

import { bookSchema, classifyBookingError, rescheduleSchema } from "./schedule-helpers";

describe("embed schedule schemas", () => {
  it("accepts valid booking input", () => {
    expect(
      bookSchema.safeParse({
        slotUtcStart: "2026-06-13T12:00:00.000Z",
        name: "Ada",
        email: "ada@example.com",
      }).success,
    ).toBe(true);
  });

  it("requires reschedule start timestamps", () => {
    expect(rescheduleSchema.safeParse({}).success).toBe(false);
  });
});

describe("classifyBookingError", () => {
  it("maps slot and not-found errors to route responses", () => {
    expect(classifyBookingError(new BookingConflictError("slot_taken"), "fallback")).toEqual({
      error: "Slot already booked",
      code: "slot_taken",
      status: 400,
    });
    expect(classifyBookingError(new Error("booking not found"), "fallback")).toMatchObject({
      code: "not_found",
      status: 404,
    });
  });

  it("maps a reschedule that lost a race to 409 booking_changed (playa-0i3qp.11.2.39)", () => {
    expect(classifyBookingError(new BookingConflictError("booking_changed"), "fallback")).toEqual({
      error: "Booking changed during reschedule; reload and try again",
      code: "booking_changed",
      status: 409,
    });
  });

  it("maps a second booking for one application to 409 already_booked (playa-0i3qp.11.2.39 review)", () => {
    expect(classifyBookingError(new BookingConflictError("already_booked"), "fallback")).toMatchObject({
      code: "already_booked",
      status: 409,
    });
  });

  it("classifies by the error's code, not its message (playa-0i3qp.11.2.39 review)", () => {
    // A plain error that happens to carry the words is not a booking conflict.
    expect(classifyBookingError(new Error("Slot already booked"), "fallback")).toMatchObject({
      code: "server_error",
      status: 500,
    });
    expect(
      classifyBookingError(new Error("Booking changed during reschedule; reload and try again"), "fallback"),
    ).toMatchObject({ code: "server_error", status: 500 });
    // A second module copy of the class still carries its name and code, whatever the message says.
    const copy = Object.assign(new Error("reworded"), { name: "BookingConflictError", code: "booking_changed" });
    expect(classifyBookingError(copy, "fallback")).toEqual({ error: "reworded", code: "booking_changed", status: 409 });
    // An unknown code on that name is not trusted.
    const unknown = Object.assign(new Error("x"), { name: "BookingConflictError", code: "other" });
    expect(classifyBookingError(unknown, "fallback")).toMatchObject({ code: "server_error" });
  });

  it("maps an archived event's refusal to 403 event_read_only (playa-0i3qp.11.2.39)", () => {
    expect(classifyBookingError(new EventReadOnlyError(), "fallback")).toEqual({
      error: "This event is archived and read-only",
      code: "event_read_only",
      status: 403,
    });
    // A second module copy of the error class still carries the code.
    const copy = Object.assign(new Error("This event is archived and read-only"), { code: "EVENT_READ_ONLY" });
    expect(classifyBookingError(copy, "fallback")).toMatchObject({ code: "event_read_only", status: 403 });
  });

  it("falls back to a fixed message when a read-only refusal carries none (playa-0i3qp.11.2.39 review)", () => {
    const blank = Object.assign(new Error(""), { code: "EVENT_READ_ONLY" });
    expect(classifyBookingError(blank, "fallback")).toEqual({
      error: "This event is archived and read-only",
      code: "event_read_only",
      status: 403,
    });
  });

  it("falls back to server errors", () => {
    expect(classifyBookingError("bad", "Booking failed")).toEqual({
      error: "Booking failed",
      code: "server_error",
      status: 500,
    });
  });
});
