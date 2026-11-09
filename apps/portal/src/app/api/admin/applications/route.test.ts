import type { NextRequest } from "next/server";

import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), select: vi.fn(), scope: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mocks.select } }));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: mocks.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: (...args: unknown[]) => mocks.scope(...args),
}));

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
  mocks.scope.mockReset().mockResolvedValue({ kind: "annual", year: 2031 });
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

/** The list query's WHERE for one GET, rendered to SQL. */
async function listWhere(url = "http://localhost/api/admin/applications") {
  const data = chain([]);
  mocks.select.mockReturnValueOnce(data).mockReturnValueOnce(chain([{ count: 0 }]));
  const response = await GET(new Request(url) as NextRequest);
  return { response, query: data.where.mock.calls[0] && new PgDialect().sqlToQuery(data.where.mock.calls[0][0]) };
}

describe("event scope (playa-0i3qp.11.2.20, ADR-132)", () => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("lists event A's applications for an event scope", async () => {
    mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    const { response, query } = await listWhere("http://localhost/api/admin/applications?eventId=event-a");

    expect(response.status).toBe(200);
    expect(query?.sql).toContain('"applications"."event_id" = $');
    expect(query?.sql).not.toContain('"applications"."year"');
    expect(query?.params).toContain("event-a");
  });

  it("lists the configured year's annual applications, not the clock year's", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2040-06-01T12:00:00Z"));

    const { query } = await listWhere();

    expect(query?.sql).toContain('"applications"."event_id" is null');
    expect(query?.params).toContain(2031);
    expect(query?.params).not.toContain(2040);
  });

  it("returns 409 EVENT_REQUIRED with candidates when the year matches several events", async () => {
    const candidates = [{ id: "event-a", name: "A", slug: "a", startDate: null, endDate: null }];
    mocks.scope.mockResolvedValue({ kind: "event_required", year: 2031, candidates });

    const response = await GET(new Request("http://localhost/api/admin/applications") as NextRequest);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2031, candidates } });
    expect(mocks.select).not.toHaveBeenCalled();
  });
});
