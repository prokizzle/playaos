// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseUrlEventSelection, urlEventSelectionQuery } from "./event-context-cookie";

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";
const OTHER_ID = "00000000-0000-4000-8000-000000000066";
const parse = (query: string, allowYear = true) => parseUrlEventSelection(new URLSearchParams(query), allowYear);

describe("parseUrlEventSelection (playa-0i3qp.11.124)", () => {
  it.each([
    ["no selection parameter", "utm_source=email", { kind: "none" }],
    ["one eventId", `eventId=${EVENT_ID}`, { kind: "event", eventId: EVENT_ID }],
    ["an eventId over a year", `year=2026&eventId=${EVENT_ID}`, { kind: "event", eventId: EVENT_ID }],
    ["one year", "year=2026", { kind: "year", year: 2026 }],
    ["an empty eventId with a year", "eventId=&year=2026", { kind: "year", year: 2026 }],
    ["an empty eventId", "eventId=", { kind: "clear" }],
    ["an empty year", "year=", { kind: "clear" }],
    ["a malformed eventId", "eventId=not-an-id", { kind: "invalid" }],
    ["a malformed year", "year=26", { kind: "invalid" }],
    ["a repeated year", "year=2026&year=2026", { kind: "invalid" }],
    ["a repeated eventId", `eventId=${EVENT_ID}&eventId=${OTHER_ID}`, { kind: "invalid" }],
    ["a repeated eventId whose first value is empty", `eventId=&eventId=${EVENT_ID}`, { kind: "invalid" }],
  ])("reads %s", (_label, query, expected) => {
    expect(parse(query)).toEqual(expected);
  });

  it("ignores year where a year is not a selection", () => {
    expect(parse("year=2026", false)).toEqual({ kind: "none" });
    expect(parse("year=2026&year=2027", false)).toEqual({ kind: "none" });
    expect(parse(`eventId=${EVENT_ID}&eventId=${OTHER_ID}`, false)).toEqual({ kind: "invalid" });
  });

  it("formats only a usable selection into a query", () => {
    expect(urlEventSelectionQuery({ kind: "event", eventId: EVENT_ID })).toBe(`?eventId=${EVENT_ID}`);
    expect(urlEventSelectionQuery({ kind: "year", year: 2026 })).toBe("?year=2026");
    expect(urlEventSelectionQuery({ kind: "clear" })).toBe("?eventId=");
    expect(urlEventSelectionQuery({ kind: "invalid" })).toBe("");
    expect(urlEventSelectionQuery({ kind: "none" })).toBe("");
  });
});
