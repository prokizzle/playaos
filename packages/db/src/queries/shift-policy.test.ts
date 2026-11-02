import { describe, expect, it } from "vitest";

import { hasShiftStarted, resolveSelfSignupCapacity } from "./shift-policy";

describe("self-service shift policy", () => {
  it.each([
    [null, 6],
    [0, 0],
    [3, 3],
  ])("resolves stored capacity %s as %s", (stored, expected) => {
    expect(resolveSelfSignupCapacity(stored)).toBe(expected);
  });
  it.each([
    ["2027-08-28", null, true],
    ["2027-08-29", null, false],
    ["2027-08-29", "08:59:00", true],
    ["2027-08-29", "09:00:00", true],
    ["2027-08-29", "09:01:00", false],
    ["2027-08-30", null, false],
    ["2027-08-30", "00:00:00", false],
  ])("evaluates Pacific date %s start %s", (shiftDate, startTime, expected) => {
    expect(hasShiftStarted({ shiftDate, startTime }, new Date("2027-08-29T16:00:00Z"))).toBe(expected);
  });
  it("keeps null-start shifts open through their Pacific date rather than the UTC date", () => {
    expect(hasShiftStarted({ shiftDate: "2027-08-29", startTime: null }, new Date("2027-08-30T06:59:59Z"))).toBe(false);
    expect(hasShiftStarted({ shiftDate: "2027-08-29", startTime: null }, new Date("2027-08-30T07:00:00Z"))).toBe(true);
  });
  it("uses Pacific standard time in winter", () => {
    expect(hasShiftStarted({ shiftDate: "2027-01-20", startTime: "09:00" }, new Date("2027-01-20T16:59:59Z"))).toBe(
      false,
    );
    expect(hasShiftStarted({ shiftDate: "2027-01-20", startTime: "09:00" }, new Date("2027-01-20T17:00:00Z"))).toBe(
      true,
    );
  });
  it("uses an event's explicit timezone at the exact shift start boundary", () => {
    expect(
      hasShiftStarted(
        { shiftDate: "2027-08-29", startTime: "09:00:00", timeZone: "America/New_York" },
        new Date("2027-08-29T12:59:59Z"),
      ),
    ).toBe(false);
    expect(
      hasShiftStarted(
        { shiftDate: "2027-08-29", startTime: "09:00:00", timeZone: "America/New_York" },
        new Date("2027-08-29T13:00:00Z"),
      ),
    ).toBe(true);
  });
  it("rolls a null-start shift over at midnight in the event timezone", () => {
    expect(
      hasShiftStarted(
        { shiftDate: "2027-08-29", startTime: null, timeZone: "America/New_York" },
        new Date("2027-08-30T03:59:59Z"),
      ),
    ).toBe(false);
    expect(
      hasShiftStarted(
        { shiftDate: "2027-08-29", startTime: null, timeZone: "America/New_York" },
        new Date("2027-08-30T04:00:00Z"),
      ),
    ).toBe(true);
  });
});
