import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ where: vi.fn(), order: vi.fn(), limit: vi.fn(), offset: vi.fn() }));
vi.mock("../client", () => ({ dbAdmin: { select: () => ({ from: () => ({ where: mocks.where }) }) } }));

import { listContacts } from "./contacts";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.where.mockReturnValue({ orderBy: mocks.order });
  mocks.order.mockReturnValue({ limit: mocks.limit });
  mocks.limit.mockReturnValue({ offset: mocks.offset });
  mocks.offset.mockResolvedValue([]);
});
it("keeps contacts scoped and combines normalized name matching with literal email matching", async () => {
  await listContacts(
    "org-1",
    { search: "  José%_\\  ", role: "member", status: "active", limit: 20, offset: 40 },
    "email",
  );
  const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0] as SQL);
  expect(query.sql).toContain('"profiles"."org_id"');
  expect(query.sql).toContain('"profiles"."email" ilike');
  expect(query.sql).toContain("public.word_similarity");
  expect(query.params).toEqual(["org-1", "member", "active", "José%_\\", "José%_\\", "%José\\%\\_\\\\%"]);
  expect(mocks.limit).toHaveBeenCalledWith(20);
  expect(mocks.offset).toHaveBeenCalledWith(40);
});
it("omits blank search rather than adding a wildcard or similarity predicate", async () => {
  await listContacts("org-1", { search: "  " });
  const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0] as SQL);
  expect(query.params).toEqual(["org-1"]);
  expect(query.sql).not.toContain("word_similarity");
  expect(query.sql).not.toContain("ilike");
});
