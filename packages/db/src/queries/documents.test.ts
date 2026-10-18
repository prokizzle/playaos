import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { findMany, findFirst } = vi.hoisted(() => ({ findMany: vi.fn(), findFirst: vi.fn() }));
vi.mock("../client", () => ({ dbAdmin: { query: { documents: { findMany, findFirst } } } }));

import { getPublishedDocumentById, listPublishedDocuments } from "./documents";

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  findFirst.mockReset().mockResolvedValue(undefined);
});

it("member API list and detail require both active status and publication in the acting camp", async () => {
  await listPublishedDocuments("org-1");
  await getPublishedDocumentById("doc-1", "org-1");
  for (const mock of [findMany, findFirst]) {
    const { sql, params } = new PgDialect().sqlToQuery(mock.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(sql).toContain('"documents"."is_active" =');
    expect(params).toEqual(expect.arrayContaining(["org-1", true]));
  }
  expect(new PgDialect().sqlToQuery(findFirst.mock.calls[0][0].where).params).toContain("doc-1");
});
