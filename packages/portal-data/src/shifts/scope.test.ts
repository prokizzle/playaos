import { shifts } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { shiftScopeWhere } from "./scope";

const render = (scope: Parameters<typeof shiftScopeWhere>[0]) => new PgDialect().sqlToQuery(shiftScopeWhere(scope));

describe("shiftScopeWhere", () => {
  it("keys the event path on event_id alone", () => {
    const query = render({ year: 2027, eventId: "event-1" });

    expect(shiftScopeWhere({ year: 2027, eventId: "event-1" })).toEqual(eq(shifts.eventId, "event-1"));
    expect(query.params).toEqual(["event-1"]);
    expect(query.sql).toBe('"shifts"."event_id" = $1');
  });

  it("limits the annual path to that year's untagged shifts", () => {
    const query = render({ year: 2026 });

    expect(shiftScopeWhere({ year: 2026 })).toEqual(and(eq(shifts.year, 2026), isNull(shifts.eventId)));
    expect(query.params).toEqual([2026]);
    expect(query.sql).toBe('("shifts"."year" = $1 and "shifts"."event_id" is null)');
  });

  it("treats an empty eventId as the annual path", () => {
    expect(render({ year: 2026, eventId: "" }).params).toEqual([2026]);
  });
});
