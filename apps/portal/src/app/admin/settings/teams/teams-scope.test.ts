import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { teamScopeCondition } from "./teams-scope";

const dialect = new PgDialect();

/** Collapse whitespace so assertions read the predicate, not the template's line breaks. */
function render(orgId: string, scope: Parameters<typeof teamScopeCondition>[1]) {
  const query = dialect.sqlToQuery(teamScopeCondition(orgId, scope));
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

describe("teamScopeCondition", () => {
  it("keeps the annual path to unclaimed year-keyed teams of the scope's year", () => {
    const { sql, params } = render("org-1", { kind: "annual", year: 2026 });

    expect(sql).toBe('("admin_teams"."event_id" is null and "admin_teams"."year" = $1)');
    expect(params).toEqual([2026]);
  });

  it("matches the event's own teams, or legacy teams only for its year's sole camp-year mapping, org-pinned", () => {
    const { sql, params } = render("org-1", eventScopeFixture({ id: "event-a" }));

    expect(sql).toContain('"admin_teams"."event_id" = $1 or ("admin_teams"."event_id" is null and exists (');
    expect(sql).toContain(
      'select 1 from legacy_camp_year_details lcy where lcy.org_id = $2 and lcy.event_id = $3 and lcy.source_year = "admin_teams"."year" and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id )',
    );
    expect(params).toEqual(["event-a", "org-1", "event-a"]);
  });

  it("binds the caller's org and event, not a fixed one", () => {
    const { params } = render("org-2", eventScopeFixture({ id: "event-b" }));

    expect(params).toEqual(["event-b", "org-2", "event-b"]);
  });
});
