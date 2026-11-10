import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The attendee read behind admin exports and contact syncs (ADR-132, playa-0i3qp.11.2.16): an event
 * scope reads that event's active participations and never a year, so a second event in the same
 * year cannot match; the annual scope keeps the `member_camp_years` read.
 */
const h = vi.hoisted(() => ({ reads: [] as Array<{ table: unknown; where: unknown }> }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: (table: unknown) => ({
        where: async (where: unknown) => {
          h.reads.push({ table, where });
          return [{ profileId: "p-1", arrivalDate: null, departureDate: null }];
        },
      }),
    }),
  },
}));

import { listScopeAttendees } from "./scope-attendees";

const render = (where: unknown) => new PgDialect().sqlToQuery(where as SQL);

describe("listScopeAttendees", () => {
  beforeEach(() => {
    h.reads.length = 0;
  });

  it("reads the event's active participations, keyed by event and not year", async () => {
    const rows = await listScopeAttendees("org-1", { kind: "event", event: { id: "event-a" }, year: 2030 } as never);

    expect(rows).toEqual([{ profileId: "p-1", arrivalDate: null, departureDate: null }]);
    expect(h.reads).toHaveLength(1);
    expect(h.reads[0]?.table).toBe(eventParticipations);
    const query = render(h.reads[0]?.where);
    expect(query.params).toEqual(["org-1", "event-a", "confirmed", "not_attending"]);
    expect(query.sql).not.toContain("year");
  });

  it("reads the year's camp-year rows on the annual path", async () => {
    await listScopeAttendees("org-1", { kind: "annual", year: 2030 } as never);

    expect(h.reads[0]?.table).toBe(memberCampYears);
    expect(render(h.reads[0]?.where).params).toEqual(["org-1", 2030]);
  });
});
