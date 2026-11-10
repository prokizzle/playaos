import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrderBy = vi.fn();
const mockWhere = vi.fn((_where: SQL) => ({ orderBy: mockOrderBy }));
const mockFrom = vi.fn(() => ({ where: mockWhere }));
const mockSelect = vi.fn(() => ({ from: mockFrom }));

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => mockSelect(),
  },
}));

import { listImportantDates } from "./important-dates";

const dialect = new PgDialect();
function rendered(where: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(where);
  return { sql: query.sql, params: query.params };
}

const ORG = "11111111-1111-4111-8111-111111111111";

describe("listImportantDates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrderBy.mockResolvedValue([]);
    mockWhere.mockReturnValue({ orderBy: mockOrderBy });
    mockFrom.mockReturnValue({ where: mockWhere });
    mockSelect.mockReturnValue({ from: mockFrom });
  });

  it("scopes to orgId and orders by date ascending", async () => {
    await listImportantDates(ORG);

    expect(mockSelect).toHaveBeenCalledOnce();
    expect(mockFrom).toHaveBeenCalledOnce();
    expect(mockWhere).toHaveBeenCalledOnce();
    expect(mockOrderBy).toHaveBeenCalledOnce();

    const whereArg = mockWhere.mock.calls[0]?.[0] as SQL;
    const query = rendered(whereArg);
    expect(query.params).toContain(ORG);
  });

  it("includes only visible rows (is_visible true or null)", async () => {
    await listImportantDates(ORG);

    const whereArg = mockWhere.mock.calls[0]?.[0] as SQL;
    const { sql, params } = rendered(whereArg);
    // Drizzle renders the real column refs; the shape is
    // org match AND (is_visible = $n OR is_visible IS NULL).
    expect(sql.toLowerCase()).toMatch(/"is_visible" = \$\d+ or "important_dates"\."is_visible" is null/);
    expect(params).toContain(true);
    expect(params).toContain(ORG);
  });

  it("filters only by org and visibility without a scope", async () => {
    await listImportantDates(ORG);

    const { sql, params } = rendered(mockWhere.mock.calls[0]?.[0] as SQL);
    expect(sql).not.toContain('"year"');
    expect(sql).not.toContain('"event_id"');
    expect(params).toEqual([ORG, true]);
  });

  it("reads an annual year's event-less dates", async () => {
    await listImportantDates(ORG, { kind: "annual", year: 2026 });

    const { sql, params } = rendered(mockWhere.mock.calls[0]?.[0] as SQL);
    expect(sql).toContain('("important_dates"."event_id" is null and "important_dates"."year" = $2)');
    expect(params).toEqual([ORG, 2026, true]);
  });

  it("reads an event's dates plus legacy dates of its camp-year provenance, not its start year (playa-0i3qp.11.19)", async () => {
    const EVENT = "22222222-2222-4222-8222-222222222222";

    await listImportantDates(ORG, { kind: "event", eventId: EVENT });

    const { sql, params } = rendered(mockWhere.mock.calls[0]?.[0] as SQL);
    expect(sql).toContain('("important_dates"."event_id" = $2 or ("important_dates"."event_id" is null and exists');
    expect(sql).toContain('lcy.org_id = $3 and lcy.event_id = $4 and lcy.source_year = "important_dates"."year"');
    expect(params).toEqual([ORG, EVENT, ORG, EVENT, true]);
  });

  it("returns rows from the query chain", async () => {
    const rows = [
      {
        id: "d1",
        title: "Build week",
        description: null,
        date: "2026-08-24",
        endDate: "2026-08-30",
        category: "event",
        year: 2026,
      },
    ];
    mockOrderBy.mockResolvedValueOnce(rows);

    await expect(listImportantDates(ORG, { kind: "annual", year: 2026 })).resolves.toEqual(rows);
  });
});
