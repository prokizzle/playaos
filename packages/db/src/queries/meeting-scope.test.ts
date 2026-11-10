import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { meetingScopeCondition } from "./meeting-scope";

const dialect = new PgDialect();
const ORG = "org-1";
const render = (...args: Parameters<typeof meetingScopeCondition>) =>
  dialect.sqlToQuery(meetingScopeCondition(...args));

describe("meetingScopeCondition (playa-0i3qp.11.22)", () => {
  it("matches an event's own meetings plus the legacy year migrated into it", () => {
    const { sql, params } = render(ORG, { kind: "event", eventId: "event-a" });

    expect(sql).toContain('"meetings"."event_id" = $1');
    expect(sql).toContain('"meetings"."event_id" is null and exists');
    expect(sql).toContain("from legacy_camp_year_details lcy");
    expect(sql).toContain('lcy.source_year = "meetings"."year"');
    expect(params).toEqual(["event-a", ORG, "event-a"]);
  });

  it("never binds a year or another event, so a same-year event sees none of event A's meetings", () => {
    const a = render(ORG, { kind: "event", eventId: "event-a" });
    const b = render(ORG, { kind: "event", eventId: "event-b" });

    expect(b.sql).toBe(a.sql);
    expect(b.params).toEqual(["event-b", ORG, "event-b"]);
    expect(b.params).not.toContain("event-a");
    expect(a.params.some((param) => typeof param === "number")).toBe(false);
  });

  it("matches only event-less meetings of the year for an annual scope", () => {
    const { sql, params } = render(ORG, { kind: "annual", year: 2026 });

    expect(sql).toBe('("meetings"."event_id" is null and "meetings"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});
