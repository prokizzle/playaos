import { describe, expect, it } from "vitest";

import {
  decodeEventSelection,
  encodeEventSelection,
  eventSelectionScope,
  hrefInScope,
  scopeKey,
  selectEvent,
} from "./event-selection";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

const params = (query: string) => new URLSearchParams(query);

describe("selectEvent", () => {
  it("prefers the link's eventId over the remembered one", () => {
    expect(selectEvent(params(`eventId=${EVENT_A}`), EVENT_B)).toEqual({
      kind: "event",
      eventId: EVENT_A,
      source: "link",
    });
  });

  it("falls back to the remembered event", () => {
    expect(selectEvent(params(""), EVENT_B)).toEqual({ kind: "event", eventId: EVENT_B, source: "cookie" });
  });

  it("normalises the id to lower case", () => {
    expect(selectEvent(params(`eventId=${EVENT_A.toUpperCase()}`), undefined)).toMatchObject({ eventId: EVENT_A });
  });

  it.each([
    ["malformed", "eventId=not-a-uuid"],
    ["empty", "eventId="],
    ["repeated", `eventId=${EVENT_A}&eventId=${EVENT_A}`],
  ])("treats a %s link id as invalid instead of falling back", (_label, query) => {
    expect(selectEvent(params(query), EVENT_B)).toEqual({ kind: "invalid" });
  });

  it("carries the link's year with its event", () => {
    expect(selectEvent(params(`eventId=${EVENT_A}&year=2027`), EVENT_B)).toEqual({
      kind: "event",
      eventId: EVENT_A,
      source: "link",
      year: 2027,
    });
  });

  it.each([
    ["malformed", "year=27"],
    ["out of range", "year=1999"],
    ["repeated", "year=2027&year=2027"],
  ])("treats a %s year beside a link event as invalid", (_label, year) => {
    expect(selectEvent(params(`eventId=${EVENT_A}&${year}`), EVENT_B)).toEqual({ kind: "invalid" });
  });

  it("does not select an event from a year-only link (playa-0i3qp.11.124)", () => {
    expect(selectEvent(params("year=2027"), EVENT_B)).toEqual({ kind: "event", eventId: EVENT_B, source: "cookie" });
    expect(selectEvent(params("year=2027"), undefined)).toEqual({ kind: "none" });
  });

  it("reads a remembered event with its year", () => {
    expect(selectEvent(params(""), `${EVENT_B}:2027`)).toEqual({
      kind: "event",
      eventId: EVENT_B,
      source: "cookie",
      year: 2027,
    });
    expect(selectEvent(params(""), `${EVENT_B}:nope`)).toEqual({ kind: "none" });
    expect(selectEvent(params(""), `${EVENT_B}:2027:x`)).toEqual({ kind: "none" });
  });

  it("ignores a malformed cookie", () => {
    expect(selectEvent(params(""), "nope")).toEqual({ kind: "none" });
  });
});

describe("the forwarded header", () => {
  it.each([
    { kind: "event", eventId: EVENT_A, source: "link" },
    { kind: "event", eventId: EVENT_A, source: "cookie" },
    { kind: "event", eventId: EVENT_A, source: "link", year: 2027 },
    { kind: "invalid" },
  ] as const)("round-trips %o", (selection) => {
    expect(decodeEventSelection(encodeEventSelection(selection))).toEqual(selection);
  });

  it("forwards nothing for no selection", () => {
    expect(encodeEventSelection({ kind: "none" })).toBeNull();
  });

  it.each([
    null,
    "",
    "link:not-a-uuid",
    `other:${EVENT_A}`,
    EVENT_A,
    `link:${EVENT_A}:27`,
  ])("reads %o as no selection", (value) => {
    expect(decodeEventSelection(value)).toEqual({ kind: "none" });
  });
});

describe("eventSelectionScope", () => {
  it("scopes reads to the selected event, else to the configured camp year", () => {
    expect(eventSelectionScope({ kind: "event", eventId: EVENT_A, source: "cookie" })).toEqual({ eventId: EVENT_A });
    expect(eventSelectionScope({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 })).toEqual({
      eventId: EVENT_A,
      year: 2027,
    });
    expect(eventSelectionScope({ kind: "none" })).toBeUndefined();
    expect(eventSelectionScope({ kind: "invalid" })).toBeUndefined();
  });
});

// The member shell's rendered scope is the authority for everything under it (#2509 review, r4559518328).
describe("scopeKey", () => {
  it("names the event and its year, or the configured camp year", () => {
    expect(scopeKey({ eventId: EVENT_A, year: 2031 })).toBe(`${EVENT_A}:2031`);
    expect(scopeKey({ eventId: EVENT_A })).toBe(EVENT_A);
    expect(scopeKey(undefined)).toBe("configured-year");
  });
});

describe("hrefInScope", () => {
  it("pins an in-app member link to the shell's event and year", () => {
    expect(hrefInScope("/member/dashboard", { eventId: EVENT_A, year: 2031 })).toBe(
      `/member/dashboard?eventId=${EVENT_A}&year=2031`,
    );
    expect(hrefInScope("/member/shelter", { eventId: EVENT_B })).toBe(`/member/shelter?eventId=${EVENT_B}`);
  });

  it("leaves the href bare for the configured camp year, which no URL can name", () => {
    expect(hrefInScope("/member/dashboard", undefined)).toBe("/member/dashboard");
  });

  it("leaves links outside the member shell alone", () => {
    expect(hrefInScope("https://camp-list.example.com", { eventId: EVENT_A })).toBe(
      "https://camp-list.example.com",
    );
    expect(hrefInScope("/admin/dashboard", { eventId: EVENT_A })).toBe("/admin/dashboard");
    expect(hrefInScope("/membership?x=1", { eventId: EVENT_A })).toBe("/membership?x=1");
  });

  // #2509 review round 4: the link's own query and hash survive; the shell's scope replaces any
  // eventId/year the link already named, so there is exactly one of each.
  it("keeps an existing query and hash, replacing only the scope parameters", () => {
    expect(hrefInScope("/member/shifts?tab=mine#today", { eventId: EVENT_A, year: 2031 })).toBe(
      `/member/shifts?tab=mine&eventId=${EVENT_A}&year=2031#today`,
    );
    expect(hrefInScope("/member#top", { eventId: EVENT_B })).toBe(`/member?eventId=${EVENT_B}#top`);
    expect(hrefInScope(`/member/shelter?eventId=${EVENT_B}&year=2030`, { eventId: EVENT_A })).toBe(
      `/member/shelter?eventId=${EVENT_A}`,
    );
  });
});
