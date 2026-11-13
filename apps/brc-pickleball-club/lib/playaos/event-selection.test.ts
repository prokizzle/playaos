import { describe, expect, it } from "vitest";

import {
  decodeEventSelection,
  encodeEventSelection,
  eventSelectionScope,
  hrefWithLinkSelection,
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

// A link the page renders while a link selection is in force keeps that selection (#2510 review): a bare
// href would read the remembered cookie instead, which may still name another event.
describe("hrefWithLinkSelection", () => {
  it("carries the link's event and year", () => {
    expect(hrefWithLinkSelection("/member", { kind: "event", eventId: EVENT_A, source: "link", year: 2027 })).toBe(
      `/member?eventId=${EVENT_A}&year=2027`,
    );
    expect(hrefWithLinkSelection("/member/onboarding", { kind: "event", eventId: EVENT_A, source: "link" })).toBe(
      `/member/onboarding?eventId=${EVENT_A}`,
    );
  });

  it("leaves the href bare for a remembered event or no selection, which the cookie already carries", () => {
    expect(hrefWithLinkSelection("/member", { kind: "event", eventId: EVENT_B, source: "cookie", year: 2027 })).toBe(
      "/member",
    );
    expect(hrefWithLinkSelection("/member", { kind: "none" })).toBe("/member");
    expect(hrefWithLinkSelection("/member", { kind: "invalid" })).toBe("/member");
  });
});
