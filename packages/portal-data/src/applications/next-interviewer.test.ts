import { type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { selectNextInterviewer } from "./next-interviewer";

/** Records the query the selection builds; the database behaviour is the RLS run's. */
function recordingTx(rows: { id: string }[]) {
  const seen: { join?: SQL; where?: SQL; orderBy: SQL[]; limit?: number } = { orderBy: [] };
  const chain = {
    from: () => chain,
    leftJoin: (_table: unknown, on: SQL) => {
      seen.join = on;
      return chain;
    },
    where: (filter: SQL) => {
      seen.where = filter;
      return chain;
    },
    groupBy: () => chain,
    orderBy: (...order: SQL[]) => {
      seen.orderBy = order;
      return chain;
    },
    limit: (n: number) => {
      seen.limit = n;
      return Promise.resolve(rows);
    },
  };
  return { tx: { select: () => chain } as never, seen };
}

const dialect = new PgDialect();
const render = (fragment: SQL | undefined) => dialect.sqlToQuery(fragment ?? sql``);

describe("selectNextInterviewer (playa-0i3qp.11.2.41)", () => {
  it("picks among the org's admins, with no JWT claim", async () => {
    const { tx, seen } = recordingTx([{ id: "admin-1" }]);

    expect(await selectNextInterviewer(tx, "org-1", { eventId: "event-1", year: 2031 })).toBe("admin-1");

    const where = render(seen.where);
    expect(where.params).toEqual(["org-1", "admin"]);
    expect(where.sql).not.toContain("current_org_id");
    expect(seen.limit).toBe(1);
  });

  it("counts load in the application's event when it has one", async () => {
    const { tx, seen } = recordingTx([]);

    await selectNextInterviewer(tx, "org-1", { eventId: "event-1", year: 2031 });

    const join = render(seen.join);
    expect(join.sql).toContain('"applications"."event_id" = $1');
    expect(join.params).toEqual(["event-1"]);
    expect(join.sql).toContain('"applications"."org_id" = "profiles"."org_id"');
  });

  it("counts load in the annual applications of the year when there is no event", async () => {
    const { tx, seen } = recordingTx([]);

    await selectNextInterviewer(tx, "org-1", { eventId: null, year: 2031 });

    const join = render(seen.join);
    expect(join.sql).toContain('"applications"."year" = $1');
    expect(join.sql).toContain('"applications"."event_id" is null');
    expect(join.params).toEqual([2031]);
  });

  it("counts load across the org, never the clock's year, when given no scope", async () => {
    const { tx, seen } = recordingTx([]);

    await selectNextInterviewer(tx, "org-1", {});

    const join = render(seen.join);
    expect(join.sql).not.toContain("year");
    expect(join.sql).not.toContain("event_id");
    expect(join.sql).not.toMatch(/current_date|now\(\)/i);
  });

  it("orders by pending invites, then least recently assigned, then profile id", async () => {
    const { tx, seen } = recordingTx([]);

    await selectNextInterviewer(tx, "org-1", { year: 2031 });

    const [pending, lastAssigned, id] = seen.orderBy.map((part) => render(part));
    expect(pending.sql).toContain("filter (where");
    expect(pending.params).toEqual(["invite_sent", "interview_scheduled"]);
    expect(lastAssigned.sql).toContain('max("applications"."reviewed_at") asc nulls first');
    expect(id.sql).toContain('"profiles"."id" asc');
  });

  it("returns null when the org has no admin", async () => {
    const { tx } = recordingTx([]);

    expect(await selectNextInterviewer(tx, "org-1", { year: 2031 })).toBeNull();
  });
});
