import { describe, expect, it } from "vitest";

import { daysToGate } from "./days-to-gate";

const LA = "America/Los_Angeles";

describe("daysToGate", () => {
  const now = new Date("2026-06-01T19:00:00Z"); // 2026-06-01 12:00 in Los Angeles

  it("returns null when the start date is missing or not a calendar date", () => {
    expect(daysToGate(null, now, LA)).toBeNull();
    expect(daysToGate(undefined, now, LA)).toBeNull();
    expect(daysToGate("soon", now, LA)).toBeNull();
  });

  it("returns whole calendar days until the start date", () => {
    expect(daysToGate("2026-06-11", now, LA)).toBe(10);
  });

  it("returns null on the start day and after it", () => {
    expect(daysToGate("2026-06-01", now, LA)).toBeNull();
    expect(daysToGate("2026-05-31", now, LA)).toBeNull();
  });

  it("counts the day in the event's time zone, not UTC", () => {
    // 2026-08-24 06:30 UTC is still 2026-08-23 23:30 in Los Angeles: the gate is tomorrow.
    const lateEvening = new Date("2026-08-24T06:30:00Z");

    expect(daysToGate("2026-08-24", lateEvening, LA)).toBe(1);
    expect(daysToGate("2026-08-24", lateEvening, "UTC")).toBeNull();
  });
});
