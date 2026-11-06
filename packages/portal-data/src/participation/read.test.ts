import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it } from "vitest";

import { ANNUAL_CAMP_DETAILS_FIELDS, ANNUAL_PARTICIPATION_FIELDS } from "./field-map";
import { readEventParticipationFields } from "./read";

const dialect = new PgDialect();
const calls: { selection?: Record<string, unknown>; join?: SQL; where?: SQL; rows: unknown[] } = { rows: [] };

/** A select chain that records the selection, join and filter, then resolves `calls.rows`. */
const db = {
  select(selection: Record<string, unknown>) {
    calls.selection = selection;
    const chain = {
      from: () => chain,
      leftJoin: (_table: unknown, on: SQL) => {
        calls.join = on;
        return chain;
      },
      where: (where: SQL) => {
        calls.where = where;
        return chain;
      },
      limit: () => Promise.resolve(calls.rows),
    };
    return chain;
  },
};

beforeEach(() => {
  calls.selection = undefined;
  calls.join = undefined;
  calls.where = undefined;
  calls.rows = [];
});

const ids = { orgId: "org-1", eventId: "event-a", profileId: "profile-1" };

it("selects every mapped field under its annual name", async () => {
  await readEventParticipationFields(db as never, ids);
  expect(Object.keys(calls.selection ?? {}).sort()).toEqual(
    [...ANNUAL_PARTICIPATION_FIELDS, ...ANNUAL_CAMP_DETAILS_FIELDS].sort(),
  );
});

it("reads one member's participation in one event of one organization", async () => {
  await readEventParticipationFields(db as never, ids);
  const where = dialect.sqlToQuery(calls.where as SQL);
  expect(where.params).toEqual(["org-1", "event-a", "profile-1"]);
  const join = dialect.sqlToQuery(calls.join as SQL).sql;
  expect(join).toContain('"camp_participation_details"."participation_id" = "event_participations"."id"');
  expect(join).toContain('"camp_participation_details"."event_id" = "event_participations"."event_id"');
});

it("returns null when the member has no participation", async () => {
  await expect(readEventParticipationFields(db as never, ids)).resolves.toBeNull();
  calls.rows = [{ attendanceResponse: "attending" }];
  await expect(readEventParticipationFields(db as never, ids)).resolves.toEqual({ attendanceResponse: "attending" });
});
