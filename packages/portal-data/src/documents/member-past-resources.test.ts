import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { pastResourceReadableByMember } from "./member-past-resources";

const render = (...args: Parameters<typeof pastResourceReadableByMember>) =>
  new PgDialect().sqlToQuery(pastResourceReadableByMember(...args));

describe("pastResourceReadableByMember (playa-0i3qp.11.2.68)", () => {
  it("admits only resources: annual ones, or an event's the member takes part in", () => {
    const { sql, params } = render("org", "member");
    expect(params).toEqual(expect.arrayContaining(["resource", "org", "member"]));
    expect(sql).toContain('"documents"."event_id" is null');
    expect(sql).toContain("past_ep.profile_id =");
    expect(params).toEqual(expect.arrayContaining(["pending", "confirmed", "waitlisted", "legacy_unknown"]));
    expect(params).not.toContain("declined");
    expect(params).not.toContain("cancelled");
  });

  it("counts published and archived events, never drafts", () => {
    const { sql } = render("org", "member");
    expect(sql).toContain("past_ev.status in ('published', 'archived')");
    expect(sql).not.toContain("'draft'");
  });

  it("has no year or current-event bound for the download check", () => {
    const { sql } = render("org", "member");
    expect(sql).not.toContain("past_ev.id <>");
    expect(sql).not.toContain("extract(year");
  });

  it("bounds the Past list to earlier years and leaves out the current event", () => {
    const { sql, params } = render("org", "member", { year: 2027, currentEventId: "event-now" });
    expect(sql).toContain("past_ev.id <>");
    expect(params).toContain("event-now");
    // An event's resource is placed by its legacy camp year, else its start date's year.
    expect(sql).toContain("coalesce(past_lcy.source_year, cast(extract(year from past_ev.start_date) as integer)");
    expect(sql).toContain('"documents"."year" <');
    expect(params).toContain(2027);
  });

  it("adds no current-event exclusion on the annual path", () => {
    const { sql } = render("org", "member", { year: 2027, currentEventId: null });
    expect(sql).not.toContain("past_ev.id <>");
    expect(sql).toContain("extract(year from past_ev.start_date)");
  });
});
