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
    expect(classifyBookingError(new Error("Slot already booked"), "fallback")).toMatchObject({
      code: "slot_taken",
      status: 400,
    });
    expect(classifyBookingError(new Error("booking not found"), "fallback")).toMatchObject({
      code: "not_found",
      status: 404,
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
