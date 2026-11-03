import type { NextRequest } from "next/server";

import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), select: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mocks.select } }));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: mocks.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { GET } from "./route";

function chain(rows: unknown[]) {
  const value = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    offset: vi.fn(),
    // biome-ignore lint/suspicious/noThenProperty: Awaitable Drizzle query test double.
    then: (resolve: (rows: unknown[]) => void) => resolve(rows),
  };
  for (const method of [value.from, value.leftJoin, value.where, value.orderBy, value.limit, value.offset])
    method.mockReturnValue(value);
  return value;
}
beforeEach(() => {
  mocks.auth.mockReset().mockResolvedValue({ user: { role: "admin", orgId: "org-1" } });
  mocks.select.mockReset();
});
it("uses aliased literal name/email search in both list and count with org-scoped joins", async () => {
  const data = chain([]);
  const count = chain([{ count: 0 }]);
  mocks.select.mockReturnValueOnce(data).mockReturnValueOnce(count);
  const response = await GET(
    new Request(
      "http://localhost/api/admin/applications?q=%20Jo%25_%20&status=pending&limit=7&offset=3",
    ) as NextRequest,
  );
  expect(response.status).toBe(200);
  const predicate = data.where.mock.calls[0][0];
  const query = new PgDialect().sqlToQuery(predicate);
  expect(query.sql).toContain('"applicant_profile"."name"');
  expect(query.sql).toContain('"applicant_profile"."email" ilike');
  expect(query.sql).toContain("word_similarity");
  expect(query.params).toContain("%Jo\\%\\_%");
  expect(query.params).toContain("org-1");
  expect(query.params).toContain("pending");
  expect(count.where.mock.calls[0][0]).toBe(predicate);
  expect(data.limit).toHaveBeenCalledWith(7);
  expect(data.offset).toHaveBeenCalledWith(3);
  for (const [index, alias] of [
    [0, "applicant_profile"],
    [1, "referrer_profile"],
  ] as const) {
    const join = new PgDialect().sqlToQuery(data.leftJoin.mock.calls[index][1]);
    expect(join.sql).toContain(`"${alias}"."org_id"`);
    expect(join.params).toEqual(["org-1"]);
  }
  expect(new PgDialect().sqlToQuery(count.leftJoin.mock.calls[0][1]).params).toEqual(["org-1"]);
});
it("does not query private applicants for non-administrators", async () => {
  mocks.auth.mockResolvedValue({ user: { role: "member", orgId: "org-1" } });
  expect((await GET(new Request("http://localhost/api/admin/applications?q=private") as NextRequest)).status).toBe(403);
  expect(mocks.select).not.toHaveBeenCalled();
});
