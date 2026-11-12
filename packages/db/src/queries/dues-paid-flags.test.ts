import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";

import { annualDuesLinesFor } from "./dues-paid-flags";

it("reads the year's annual dues lines only, never an event's (playa-0i3qp.11.99)", () => {
  const { sql, params } = new PgDialect().sqlToQuery(annualDuesLinesFor(2026));
  expect(sql).toMatch(/dp\.year = \$\d+::int\s+AND dp\.event_id IS NULL/);
  expect(params).toEqual([2026]);
});
