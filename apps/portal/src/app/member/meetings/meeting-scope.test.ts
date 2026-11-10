import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { meetingScopeCondition } from "./meeting-scope";

/**
 * The member meetings scope (ADR-132/128): an event reads its own meetings plus legacy event-less
 * meetings of the year it was migrated from, with the provenance lookup bound to the org and that
 * event; the annual path reads event-less meetings of its year only.
 */

const render = (orgId: string, scope: Parameters<typeof meetingScopeCondition>[1]) =>
  new PgDialect().sqlToQuery(meetingScopeCondition(orgId, scope));

describe("meetingScopeCondition", () => {
  it("binds an event's own meetings or the legacy year it was migrated from, never another event", () => {
    const { sql, params } = render("org-1", eventScopeFixture({ id: "event-a" }, 2026));

    expect(sql).toMatch(/^\("meetings"\."event_id" = \$1 or \("meetings"\."event_id" is null and exists \(/);
    expect(sql).toContain("from legacy_camp_year_details lcy");
    expect(sql).toMatch(/lcy\.org_id = \$2 and lcy\.event_id = \$3 and lcy\.source_year = "meetings"\."year"/);
    expect(params).toEqual(["event-a", "org-1", "event-a"]);
    // The event path never binds a year: legacy rows come only from the event's provenance row.
    expect(params).not.toContain(2026);
    expect(params).not.toContain("event-b");
  });

  it("binds same-year event B to its own id only", () => {
    const a = render("org-1", eventScopeFixture({ id: "event-a" }, 2026));
    const b = render("org-1", eventScopeFixture({ id: "event-b" }, 2026));

    expect(b.sql).toBe(a.sql);
    expect(b.params).toEqual(["event-b", "org-1", "event-b"]);
    expect(b.params).not.toContain("event-a");
  });

  it("carries the caller's org into the provenance lookup", () => {
    const { params } = render("org-2", eventScopeFixture({ id: "event-a", orgId: "org-2" }));
    expect(params).toEqual(["event-a", "org-2", "event-a"]);
  });

  it("binds event-less meetings of the annual year only", () => {
    const { sql, params } = render("org-1", { kind: "annual", year: 2026 });

    expect(sql).toBe('("meetings"."event_id" is null and "meetings"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});
