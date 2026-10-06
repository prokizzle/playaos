import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockJoin, mockRows, mockSelect } = vi.hoisted(() => {
  const mockJoin = vi.fn();
  const mockRows = [{ userId: "member-1", profile: null }];
  const mockSelect = vi.fn(() => ({
    from: () => ({
      leftJoin: (_table: unknown, condition: unknown) => {
        mockJoin(condition);
        return {
          where: () => ({
            orderBy: () => ({
              limit: () => ({ offset: () => Promise.resolve(mockRows) }),
            }),
          }),
        };
      },
    }),
  }));
  return { mockJoin, mockRows, mockSelect };
});

vi.mock("../client", () => ({ dbAdmin: { select: mockSelect } }));

import { PgDialect } from "drizzle-orm/pg-core";

import { listAdminTicketRows } from "./tickets";

describe("listAdminTicketRows", () => {
  beforeEach(() => {
    mockJoin.mockReset();
    mockSelect.mockClear();
  });

  it("scopes joined profile identity to the same org", async () => {
    await expect(listAdminTicketRows("org-1", { year: 2026, limit: 20, offset: 0 })).resolves.toEqual(mockRows);

    const [joinCondition] = mockJoin.mock.calls[0] as [Parameters<PgDialect["sqlToQuery"]>[0]];
    const query = new PgDialect().sqlToQuery(joinCondition);
    expect(query.sql).toContain('"profiles"."id"');
    expect(query.sql).toContain('"profiles"."org_id"');
    expect(query.params).toContain("org-1");
  });
});
