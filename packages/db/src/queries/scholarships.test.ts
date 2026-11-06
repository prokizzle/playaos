import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindMany = vi.fn();
vi.mock("../client", () => ({
  dbAdmin: { query: { scholarships: { findMany: (...args: unknown[]) => mockFindMany(...args) } } },
}));

import { listScholarships } from "./scholarships";

function whereSql() {
  const [{ where }] = mockFindMany.mock.calls[0] as [{ where: Parameters<PgDialect["sqlToQuery"]>[0] }];
  return new PgDialect().sqlToQuery(where);
}

beforeEach(() => {
  mockFindMany.mockReset();
  mockFindMany.mockResolvedValue([]);
});

describe("listScholarships", () => {
  it("excludes event rows on the annual path, so a backfilled row keeping its year is not mixed in", async () => {
    await listScholarships("org-1", { year: 2026, annualOnly: true });
    const { sql, params } = whereSql();
    expect(sql).toContain('"scholarships"."year" = $2');
    expect(sql).toContain('"scholarships"."event_id" is null');
    expect(params).toEqual(["org-1", 2026]);
  });

  it("keeps a plain year filter unchanged when annualOnly is not set", async () => {
    await listScholarships("org-1", { year: 2026 });
    expect(whereSql().sql).not.toContain("is null");
  });
});
