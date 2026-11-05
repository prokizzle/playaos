import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));

const { listEventDuesStatus } = await import("./event-dues-status");

function query(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    offset: vi.fn().mockResolvedValue(rows),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle query is thenable
    then: (resolve: (rows: unknown[]) => void) => resolve(rows),
  };
  for (const fn of [c.from, c.where, c.orderBy, c.limit]) fn.mockReturnValue(c);
  return c;
}
const dialect = new PgDialect();

beforeEach(() => vi.resetAllMocks());

it("scopes to the org and event, applies member and status filters, and pages by user id", async () => {
  const q = query([{ userId: "u1" }]);
  m.select.mockReturnValue(q);
  const rows = await listEventDuesStatus("org", "event-1", {
    userId: "u1",
    paymentStatus: "partial",
    limit: 11,
    offset: 20,
  });
  expect(rows).toEqual([{ userId: "u1" }]);
  const where = dialect.sqlToQuery(q.where.mock.calls[0][0]);
  expect(where.sql).toContain('"event_user_payment_status"."event_id"');
  expect(where.params).toEqual(["org", "event-1", "u1", "partial"]);
  expect(dialect.sqlToQuery(q.orderBy.mock.calls[0][0]).sql).toBe('"event_user_payment_status"."user_id" asc');
  expect(q.limit).toHaveBeenCalledWith(11);
  expect(q.offset).toHaveBeenCalledWith(20);
});

it("returns every participant when unpaged and unfiltered", async () => {
  const q = query([]);
  m.select.mockReturnValue(q);
  await listEventDuesStatus("org", "event-1");
  expect(dialect.sqlToQuery(q.where.mock.calls[0][0]).params).toEqual(["org", "event-1"]);
  expect(q.limit).not.toHaveBeenCalled();
});
