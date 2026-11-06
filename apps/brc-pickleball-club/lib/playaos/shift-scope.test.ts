import { ApiClientError } from "@playaos/api-client";
import { expect, it } from "vitest";
import { createShiftScopeCheck, isAmbiguousShiftYear, ShiftEventUnavailableError } from "./shift-scope";

it("accepts the one event the server resolved the year to, whatever its status or start date", () => {
  const check = createShiftScopeCheck(2027);
  // A draft event, or one mapped by legacy camp-year provenance, may carry another row year.
  expect(() => [{ year: 2027, eventId: "draft" }, { year: 2026, eventId: "draft" }].forEach(check)).not.toThrow();
});

it("accepts untagged annual rows of the requested year", () => {
  const check = createShiftScopeCheck(2027);
  expect(() => [{ year: 2027, eventId: null }, { year: 2027 }].forEach(check)).not.toThrow();
});

it.each([
  [[{ year: 2027, eventId: "a" }, { year: 2027, eventId: "b" }]],
  [[{ year: 2027, eventId: "a" }, { year: 2027, eventId: null }]],
  [[{ year: 2026, eventId: null }]],
])("rejects rows that do not share one server-chosen scope %#", (rows) => {
  const check = createShiftScopeCheck(2027);
  expect(() => rows.forEach(check)).toThrow(ShiftEventUnavailableError);
});

it("recognises the API's ambiguous-year conflict", () => {
  expect(isAmbiguousShiftYear(new ApiClientError(409, "EVENT_REQUIRED", "Pick an event"))).toBe(true);
  expect(isAmbiguousShiftYear(new ApiClientError(503, "UNAVAILABLE", "down"))).toBe(false);
  // Only the ADR-132 ambiguity code: another 409 is not a "year unavailable" state.
  expect(isAmbiguousShiftYear(new ApiClientError(409, "CONFLICT", "Already signed up"))).toBe(false);
  expect(isAmbiguousShiftYear(new Error("409"))).toBe(false);
});
