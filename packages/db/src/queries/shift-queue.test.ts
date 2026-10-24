import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Tx } from "../plan-limits";
import { lockShiftRows, promoteShiftWaitlist } from "./shift-queue";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-01T14:00:00Z"));
});
afterEach(() => vi.useRealTimers());
function transaction(execute = vi.fn()) {
  return { tx: { execute } as unknown as Tx, execute };
}
it("sorts and deduplicates tenant-scoped parent locks in one query", async () => {
  const { tx, execute } = transaction(vi.fn().mockResolvedValue([]));
  await lockShiftRows(tx, "org", ["b", "a", "b"]);
  expect(execute).toHaveBeenCalledTimes(1);
  const query = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  expect(query.params).toEqual(["org", "a", "b"]);
  expect(query.sql).toMatch(/order by "shifts"."id" for update/);
  expect(await lockShiftRows(tx, "org", [])).toEqual([]);
  expect(execute).toHaveBeenCalledTimes(1);
});
it("relocks the parent and promotes all free canonical slots in oldest-first order", async () => {
  const { tx, execute } = transaction(
    vi
      .fn()
      .mockResolvedValueOnce([{ id: "shift", shift_date: "2026-08-30", start_time: null, max_slots: null }])
      .mockResolvedValueOnce([{ id: "first" }, { id: "second" }]),
  );
  expect(await promoteShiftWaitlist(tx, "org", "shift")).toEqual(["first", "second"]);
  const query = new PgDialect().sqlToQuery(execute.mock.calls[1][0]);
  expect(query.params).toEqual(["org", "shift", 6, "org", "shift", "org", "shift"]);
  expect(query.sql).toContain("limit greatest(0,");
  expect(query.sql).toContain('order by "shift_signups"."waitlisted_at", "shift_signups"."id"');
  expect(query.sql).toContain('"canceled_at" is null');
  expect(query.sql).toContain('"waitlisted_at" is null');
  expect(query.sql).toContain('"waitlisted_at" is not null');
  expect(query.sql).toContain('returning "shift_signups"."id" as id');
});
it.each([{ rows: [] }, { rows: [{ id: "shift", shift_date: "2026-06-30", start_time: null, max_slots: 3 }] }])(
  "never promotes missing or started shifts",
  async ({ rows }) => {
    const { tx, execute } = transaction(vi.fn().mockResolvedValue(rows));
    expect(await promoteShiftWaitlist(tx, "org", "shift")).toEqual([]);
    expect(execute).toHaveBeenCalledTimes(1);
  },
);
it("does not report promotions when the guarded update returns none", async () => {
  const { tx } = transaction(
    vi
      .fn()
      .mockResolvedValueOnce([{ id: "shift", shift_date: "2026-08-30", start_time: null, max_slots: 1 }])
      .mockResolvedValueOnce([]),
  );
  expect(await promoteShiftWaitlist(tx, "org", "shift")).toEqual([]);
});

it.each([null, 2])("uses the caller's null-capacity policy (%s)", async (nullCapacity) => {
  const { tx, execute } = transaction(
    vi
      .fn()
      .mockResolvedValueOnce([{ id: "shift", shift_date: "2026-08-30", start_time: null, max_slots: null }])
      .mockResolvedValueOnce([{ id: "queued" }]),
  );
  expect(await promoteShiftWaitlist(tx, "org", "shift", { nullCapacity })).toEqual(["queued"]);
  const query = new PgDialect().sqlToQuery(execute.mock.calls[1][0]);
  if (nullCapacity === null) {
    expect(query.sql).toContain("limit all");
    expect(query.sql).not.toContain("count(*)");
  } else {
    expect(query.sql).toContain("limit greatest(0,");
    expect(query.params).toContain(2);
  }
});
it("keeps an explicit stored capacity authoritative over null-policy overrides", async () => {
  const { tx, execute } = transaction(
    vi
      .fn()
      .mockResolvedValueOnce([{ id: "shift", shift_date: "2026-08-30", start_time: null, max_slots: 4 }])
      .mockResolvedValueOnce([]),
  );
  await promoteShiftWaitlist(tx, "org", "shift", { nullCapacity: null });
  const query = new PgDialect().sqlToQuery(execute.mock.calls[1][0]);
  expect(query.sql).not.toContain("limit all");
  expect(query.params).toContain(4);
});
