import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventEndedBefore } from "./prior-attendance";

describe("eventEndedBefore", () => {
  it("falls back to the start date when a past event has no end date", () => {
    const { sql, params } = new PgDialect().sqlToQuery(eventEndedBefore("2027-08-25"));

    // A bare `end_date < $1` is NULL for undated events, silently dropping prior attendance.
    expect(sql).toBe('coalesce("events"."end_date", "events"."start_date") < $1');
    expect(params).toEqual(["2027-08-25"]);
  });
});
