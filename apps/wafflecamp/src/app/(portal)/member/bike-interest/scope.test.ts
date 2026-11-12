import { describe, expect, it } from "vitest";

import { parseBikeInterestScope } from "./scope";

const EVENT = "11111111-1111-4111-8111-111111111111";

describe("parseBikeInterestScope", () => {
  it("reads an event id", () => {
    expect(parseBikeInterestScope({ eventId: EVENT })).toEqual({ eventId: EVENT });
  });

  it("keeps the event's resolved year with it", () => {
    expect(parseBikeInterestScope({ eventId: EVENT, year: "2031" })).toEqual({ eventId: EVENT, year: 2031 });
  });

  it("drops a malformed year and keeps the event", () => {
    expect(parseBikeInterestScope({ eventId: EVENT, year: "20x1" })).toEqual({ eventId: EVENT });
  });

  it("reads an annual year", () => {
    expect(parseBikeInterestScope({ year: "2026" })).toEqual({ year: 2026 });
  });

  it.each([
    [{}],
    [{ eventId: "not-a-uuid" }],
    [{ eventId: "not-a-uuid", year: "2026" }],
    [{ eventId: [EVENT, EVENT] }],
    [{ year: "26" }],
    [{ year: "2026abc" }],
    [{ year: "1999" }],
  ])("ignores a missing or malformed scope %j", (params) => {
    expect(parseBikeInterestScope(params)).toEqual({});
  });
});
