import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { bikeRentalScopeCondition } from "./bike-scope";

/**
 * The rental scope (ADR-132/128): an event reads its own rentals plus legacy event-less rentals of
 * the year it was migrated from, with the provenance lookup bound to the org and that event; the
 * annual path reads event-less rentals of its year only.
 */

const render = (orgId: string, scope: Parameters<typeof bikeRentalScopeCondition>[1]) =>
  new PgDialect().sqlToQuery(bikeRentalScopeCondition(orgId, scope));

describe("bikeRentalScopeCondition", () => {
  it("binds an event's own rentals or the legacy year it was migrated from, never another event", () => {
    const { sql, params } = render("org-1", eventScopeFixture({ id: "event-a" }, 2026));

    expect(sql).toMatch(/^\("bike_rentals"\."event_id" = \$1 or \("bike_rentals"\."event_id" is null and exists \(/);
    expect(sql).toContain("from legacy_camp_year_details lcy");
    expect(sql).toMatch(/lcy\.org_id = \$2 and lcy\.event_id = \$3 and lcy\.source_year = "bike_rentals"\."year"/);
    expect(params).toEqual(["event-a", "org-1", "event-a"]);
    // The event path never binds a year: the legacy rows come from the event's provenance row.
    expect(params).not.toContain(2026);
    expect(params).not.toContain("event-b");
  });

  it("carries the caller's org into the provenance lookup", () => {
    const { params } = render("org-2", eventScopeFixture({ id: "event-a", orgId: "org-2" }));
    expect(params).toEqual(["event-a", "org-2", "event-a"]);
  });

  it("binds event-less rentals of the annual year only", () => {
    const { sql, params } = render("org-1", { kind: "annual", year: 2026 });

    expect(sql).toBe('("bike_rentals"."event_id" is null and "bike_rentals"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});
