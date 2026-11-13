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

  it("leaves draft-event rows out in the query when hideDraftEvents is set (playa-0i3qp.11.127)", async () => {
    await listScholarships("org-1", { userId: "user-1", hideDraftEvents: true, limit: 2 });
    const { sql, params } = whereSql();
    expect(sql).toContain(
      '("scholarships"."event_id" is null or "scholarships"."event_id" not in (select "id" from "events" where ("events"."org_id" = $3 and "events"."status" = $4)))',
    );
    // The draft-id subquery is scoped to the caller's org too, not only the outer WHERE.
    expect(params).toEqual(["org-1", "user-1", "org-1", "draft"]);
    // The predicate is in the WHERE, so limit and offset apply to visible rows only.
    expect(mockFindMany).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
  });

  it("adds no draft predicate by default", async () => {
    await listScholarships("org-1", {});
    expect(whereSql().sql).not.toContain("events");
  });
});
