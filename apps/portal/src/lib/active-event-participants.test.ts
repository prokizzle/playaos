import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ wheres: [] as unknown[], rows: [] as { profileId: string }[] }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: async (where: unknown) => {
          h.wheres.push(where);
          return h.rows;
        },
      }),
    }),
  },
}));

import { activeParticipationCondition, listActiveEventParticipantIds } from "./active-event-participants";

const render = (where: unknown) => new PgDialect().sqlToQuery(where as SQL);

describe("active event participants", () => {
  beforeEach(() => {
    h.wheres.length = 0;
    h.rows = [];
  });

  it("counts confirmed participants who have not answered not attending", () => {
    const query = render(activeParticipationCondition());
    expect(query.sql).toBe(
      '("event_participations"."status" = $1 and ("event_participations"."attendance_response" is null or "event_participations"."attendance_response" <> $2))',
    );
    expect(query.params).toEqual(["confirmed", "not_attending"]);
  });

  it("scopes the read to the org and event, and returns the ids", async () => {
    h.rows = [{ profileId: "p-1" }];

    const ids = await listActiveEventParticipantIds("org-1", "event-a", ["p-1", "p-2"]);

    expect([...ids]).toEqual(["p-1"]);
    expect(render(h.wheres[0]).params).toEqual(["org-1", "event-a", "confirmed", "not_attending", "p-1", "p-2"]);
  });

  it("reads nothing for an empty candidate list", async () => {
    expect(await listActiveEventParticipantIds("org-1", "event-a", [])).toEqual(new Set());
    expect(h.wheres).toHaveLength(0);
  });
});
