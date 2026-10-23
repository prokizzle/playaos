import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  profile: vi.fn().mockResolvedValue({ firstName: "Ada", lastName: "Member" }),
  past: vi.fn().mockResolvedValue([]),
  join: vi.fn(),
  where: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: queries.profile }, documents: { findMany: queries.past } },
    select: () => ({
      from: () => ({
        leftJoin: (...args: unknown[]) => {
          queries.join(...args);
          return {
            where: (...conditions: unknown[]) => {
              queries.where(...conditions);
              return { orderBy: async () => [] };
            },
          };
        },
      }),
    }),
  },
}));

import { memberDocumentPage } from "./admin";

it("excludes drafts and inactive documents in current and historic member reads", async () => {
  await expect(memberDocumentPage("camp-id", "member-id", 2027)).resolves.toEqual({
    defaultLegalName: "Ada Member",
    documents: [],
    pastYearGroups: [],
  });
  const dialect = new PgDialect();
  const current = dialect.sqlToQuery(queries.where.mock.calls[0][0]);
  const past = dialect.sqlToQuery(queries.past.mock.calls[0][0].where);
  for (const query of [current, past]) {
    expect(query.sql).toContain('"published_at" is not null');
    expect(query.sql).toContain('"is_active" =');
    expect(query.params).toEqual(expect.arrayContaining(["camp-id", 2027, true]));
  }
  expect(past.params).toContain("resource");
  const signatureJoin = dialect.sqlToQuery(queries.join.mock.calls[0][1]);
  expect(signatureJoin.params).toEqual(expect.arrayContaining(["camp-id", "member-id"]));
});
