import { addOns, commitments } from "@playa-os/db/schema";
import { and, eq, isNull, or } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { definitionScope, effectiveDefinitionsByName } from "./definition-scope";

describe("definitionScope", () => {
  it("accepts the event's own definitions and reusable organization definitions on the event path", () => {
    expect(definitionScope(commitments, { eventId: "event-1", year: 2026 })).toEqual(
      or(eq(commitments.eventId, "event-1"), and(isNull(commitments.eventId), isNull(commitments.year))),
    );
  });

  it("limits the annual path to that year's non-event definitions", () => {
    expect(definitionScope(addOns, { eventId: null, year: 2026 })).toEqual(
      and(eq(addOns.year, 2026), isNull(addOns.eventId)),
    );
    expect(definitionScope(addOns, { year: 2026 })).toEqual(and(eq(addOns.year, 2026), isNull(addOns.eventId)));
  });
});

describe("effectiveDefinitionsByName", () => {
  it("lets the event-owned definition win over a reusable one with the same name, regardless of order", () => {
    const reusable = { id: "r", name: "shifts", eventId: null };
    const owned = { id: "e", name: "shifts", eventId: "event-1" };
    const other = { id: "o", name: "early_arrival", eventId: null };

    expect(effectiveDefinitionsByName([reusable, other, owned])).toEqual([other, owned]);
    expect(effectiveDefinitionsByName([owned, other, reusable])).toEqual([owned, other]);
  });

  it("keeps every definition when names do not collide", () => {
    const rows = [
      { id: "a", name: "a", eventId: null },
      { id: "b", name: "b", eventId: "event-1" },
    ];
    expect(effectiveDefinitionsByName(rows)).toEqual(rows);
  });
});
