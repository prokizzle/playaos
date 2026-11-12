import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { dateScopeCondition } from "./dates-scope";

const dialect = new PgDialect();

/** Collapse whitespace so assertions read the predicate, not the template's line breaks. */
function render(orgId: string, scope: Parameters<typeof dateScopeCondition>[1]) {
  const query = dialect.sqlToQuery(dateScopeCondition(orgId, scope));
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

describe("dateScopeCondition", () => {
  it("keeps the annual path to unclaimed year-keyed dates of the scope's year", () => {
    const { sql, params } = render("org-1", { kind: "annual", year: 2026 });

    expect(sql).toBe('("important_dates"."event_id" is null and "important_dates"."year" = $1)');
    expect(params).toEqual([2026]);
  });

  it("matches the event's own dates or legacy dates of its camp-year provenance, org-pinned", () => {
    const { sql, params } = render("org-1", eventScopeFixture({ id: "event-a" }));

    expect(sql).toContain('"important_dates"."event_id" = $1 or ("important_dates"."event_id" is null and exists (');
    expect(sql).toContain(
      'select 1 from legacy_camp_year_details lcy where lcy.org_id = $2 and lcy.event_id = $3 and lcy.source_year = "important_dates"."year" and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id )',
    );
    expect(params).toEqual(["event-a", "org-1", "event-a"]);
  });

  it("binds the caller's org and event, not a fixed one", () => {
    const { params } = render("org-2", eventScopeFixture({ id: "event-b" }));

    expect(params).toEqual(["event-b", "org-2", "event-b"]);
  });
});
