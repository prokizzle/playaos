import { discountCodes } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { discountScopeWhere } from "./discount-scope";

/** The rendered SQL of a filter on discount_codes, as Postgres would receive it. */
function render(scope: Parameters<typeof discountScopeWhere>[1]) {
  return new PgDialect().sqlToQuery(discountScopeWhere("org-1", scope));
}

describe("discountScopeWhere (ADR-129, playa-0i3qp.11.11)", () => {
  it("an event owns the codes linked to it in discount_code_events, never a year match", () => {
    const { sql, params } = render({ kind: "event", eventId: "event-a" });

    expect(sql).toContain('"discount_codes"."org_id" = $1');
    expect(sql).toMatch(/exists \(select 1 from "discount_code_events" where/);
    expect(sql).toContain('"discount_code_events"."discount_code_id" = "discount_codes"."id"');
    expect(sql).not.toContain('"discount_codes"."year"');
    expect(params).toEqual(["org-1", "org-1", "event-a"]);
  });

  it("the annual path keeps its year filter", () => {
    const { sql, params } = render({ kind: "annual", year: 2030 });

    expect(sql).toBe('("discount_codes"."org_id" = $1 and "discount_codes"."year" = $2)');
    expect(params).toEqual(["org-1", 2030]);
    expect(discountCodes.year.name).toBe("year");
  });
});
