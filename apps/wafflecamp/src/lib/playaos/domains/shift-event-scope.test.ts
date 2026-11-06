import { ApiClientError } from "@playaos/api-client";
import { describe, expect, it } from "vitest";

import {
  ambiguousShiftYearMessage,
  isAmbiguousShiftYear,
  scopeShiftOperation,
  yearOfDate,
  yearScope,
} from "./shift-event-scope";

describe("yearScope", () => {
  it("sends the year alone and leaves the event to the API", () => {
    expect(yearScope(2026)).toEqual({ year: 2026 });
  });

  it("sends no scope without a year so the API applies its configured camp year", () => {
    expect(yearScope(undefined)).toEqual({});
  });
});

describe("scopeShiftOperation", () => {
  it("keeps a caller's explicit scope", () => {
    const input = { action: "clear_day" as const, date: "2026-08-25", eventId: "chosen" };
    expect(scopeShiftOperation(input)).toBe(input);
  });

  it("scopes bulk_create by the year of its dates and passes mixed-year batches through for the API to reject", () => {
    const base = {
      action: "bulk_create" as const,
      shiftTypeId: "t",
      startTime: "09:00",
      endTime: "11:00",
      maxSlots: 2,
    };
    expect(scopeShiftOperation({ ...base, dates: ["2026-08-24", "2026-08-25"] })).toEqual({
      ...base,
      dates: ["2026-08-24", "2026-08-25"],
      year: 2026,
    });
    const mixed = { ...base, dates: ["2025-08-24", "2026-08-25"] };
    expect(scopeShiftOperation(mixed)).toBe(mixed);
  });

  it("scopes create_shift by its shift date's year, never choosing an event itself", () => {
    const input = {
      action: "create_shift" as const,
      shiftTypeId: "t",
      shiftDate: "2026-08-24",
      startTime: "09:00",
      endTime: "11:00",
      maxSlots: 2,
    };
    expect(scopeShiftOperation(input)).toEqual({ ...input, year: 2026 });
  });

  it("leaves id-keyed actions alone", () => {
    const input = { action: "delete_shift" as const, id: "shift" };
    expect(scopeShiftOperation(input)).toBe(input);
  });
});

it("reads the year from a calendar date only", () => {
  expect(yearOfDate("2026-08-24")).toBe(2026);
  expect(yearOfDate("not-a-date")).toBeUndefined();
  expect(yearOfDate(undefined)).toBeUndefined();
});

describe("isAmbiguousShiftYear", () => {
  it("recognises the API's 409 EVENT_REQUIRED for a year with several events", () => {
    expect(
      isAmbiguousShiftYear(new ApiClientError(409, "EVENT_REQUIRED", "Year 2026 matches more than one event")),
    ).toBe(true);
  });

  it("leaves other conflicts, statuses and plain errors to the caller", () => {
    expect(isAmbiguousShiftYear(new ApiClientError(409, "CONFLICT", "Shift is full"))).toBe(false);
    expect(isAmbiguousShiftYear(new ApiClientError(400, "EVENT_REQUIRED", "Bad request"))).toBe(false);
    expect(isAmbiguousShiftYear(new Error("EVENT_REQUIRED"))).toBe(false);
    expect(isAmbiguousShiftYear(undefined)).toBe(false);
  });

  it("names the year and asks for an event", () => {
    expect(ambiguousShiftYearMessage(2026)).toMatch(/2026 has more than one camp event/);
    expect(ambiguousShiftYearMessage(2026)).toMatch(/choose/i);
  });
});
