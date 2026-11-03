import { describe, expect, it } from "vitest";
import { eventScopedData, readEventId } from "./event-scope";

const EVENT = "33333333-3333-4333-8333-333333333333";

describe("queue message event scope", () => {
  it("treats a legacy message without eventId as org-wide", () => {
    expect(readEventId({ orgId: "org" })).toBeUndefined();
    expect(eventScopedData({ orgId: "org" }, { a: "1" })).toEqual({ a: "1" });
    expect(eventScopedData({ orgId: "org" })).toEqual({});
  });

  it("carries a canonical eventId into notification data", () => {
    expect(readEventId({ eventId: EVENT })).toBe(EVENT);
    expect(eventScopedData({ eventId: EVENT }, { a: "1" })).toEqual({ a: "1", eventId: EVENT });
  });

  it.each([null, "2026", 2026, "", "not-a-uuid", "33333333-3333-0333-8333-333333333333", "33333333-3333-4333-c333-333333333333"])("rejects malformed eventId %s instead of guessing", (eventId) => {
    expect(() => readEventId({ eventId })).toThrow(/Invalid eventId/);
  });
});
