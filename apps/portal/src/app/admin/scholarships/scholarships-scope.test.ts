import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: vi.fn() }));

const { scholarshipsInScope } = await import("./page-data");

const dialect = new PgDialect();

/** Two events in one year are the case a year cannot tell apart (ADR-132, playa-0i3qp.11.2.19). */
describe("scholarshipsInScope", () => {
  it.each(["burn", "regional"])("selects only same-year event %s's awards", (eventId) => {
    const { sql, params } = dialect.sqlToQuery(scholarshipsInScope({ year: 2030, eventId }));
    expect(sql).toMatch(/"scholarships"\."event_id" = \$1/);
    expect(sql).not.toMatch(/"year"/);
    expect(params).toEqual([eventId]);
  });

  it("selects the year's event-less awards on the annual path", () => {
    const { sql, params } = dialect.sqlToQuery(scholarshipsInScope({ year: 2030 }));
    expect(sql).toMatch(/"scholarships"\."year" = \$1 and "scholarships"\."event_id" is null/);
    expect(params).toEqual([2030]);
  });
});
