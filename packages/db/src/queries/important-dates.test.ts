import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrderBy = vi.fn();
const mockWhere = vi.fn(() => ({ orderBy: mockOrderBy }));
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

  it("filters by year when provided", async () => {
    await listImportantDates(ORG, 2026);

    const whereArg = mockWhere.mock.calls[0]?.[0] as SQL;
    const query = rendered(whereArg);
    expect(query.params).toEqual(expect.arrayContaining([ORG, 2026, true]));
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

    await expect(listImportantDates(ORG, 2026)).resolves.toEqual(rows);
  });
});
