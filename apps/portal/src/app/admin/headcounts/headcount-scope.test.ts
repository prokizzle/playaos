import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { headcountScopeQuery } from "./headcount-scope";

describe("headcountScopeQuery", () => {
  it("builds the event query string only for an event scope", () => {
    expect(headcountScopeQuery({ kind: "annual", year: 2026 })).toBe("");
    expect(headcountScopeQuery(eventScopeFixture({ id: "a b" }))).toBe("?eventId=a%20b");
  });
});
