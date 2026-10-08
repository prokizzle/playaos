import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ select: vi.fn(), wheres: [] as unknown[] }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: m.select, query: { memberCampYears: { findFirst: vi.fn() } } },
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: vi.fn().mockResolvedValue(null) }));

const { getMemberShiftView } = await import("./member-view");

beforeEach(() => {
  m.wheres = [];
  m.select.mockImplementation(() => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: (condition: unknown) => {
        m.wheres.push(condition);
        return Promise.resolve([{ shiftId: "shift-1" }]);
      },
    };
    return chain;
  });
});

it("excludes cancelled and waitlisted signups from the member's shifts and coworkers", async () => {
  await getMemberShiftView("org-1", "member-1");
  expect(m.wheres).toHaveLength(2);
  for (const where of m.wheres) {
    const { sql } = new PgDialect().sqlToQuery(where as never);
    expect(sql).toContain('"canceled_at" is null');
    expect(sql).toContain('"waitlisted_at" is null');
  }
});
