import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  profile: vi.fn().mockResolvedValue({ firstName: "Ada", lastName: "Member" }),
  past: vi.fn().mockResolvedValue([]),
  join: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn().mockResolvedValue([]),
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
              return { orderBy: queries.orderBy };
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

it("reads the selected event's documents plus the year's unscoped ones on the event path (ADR-132)", async () => {
  queries.where.mockClear();
  const EVENT = "33333333-3333-4333-8333-333333333333";
  await memberDocumentPage("camp-id", "member-id", 2027, EVENT);
  const dialect = new PgDialect();
  const current = dialect.sqlToQuery(queries.where.mock.calls[0][0]);
  // Legacy and shared documents carry no event; another event's documents never match.
  expect(current.sql).toContain(
    '("documents"."event_id" = $2 or ("documents"."event_id" is null and "documents"."year" = $3))',
  );
  expect(current.params.slice(0, 3)).toEqual(["camp-id", EVENT, 2027]);
  // Earlier years' resources follow the same rule, and only this event's or legacy signatures count.
  const past = dialect.sqlToQuery(queries.past.mock.calls.at(-1)?.[0].where);
  expect(past.sql).toContain('("documents"."event_id" is null or "documents"."event_id" in');
  expect(past.params).toContain(EVENT);
  const signatureJoin = dialect.sqlToQuery(queries.join.mock.calls.at(-1)?.[1]);
  expect(signatureJoin.sql).toContain(
    '("document_signatures"."event_id" = $3 or "document_signatures"."event_id" is null)',
  );
});

it("hides other events' documents from a member's annual read (ADR-132)", async () => {
  queries.where.mockClear();
  const VISIBLE = "44444444-4444-4444-8444-444444444444";
  await memberDocumentPage("camp-id", "member-id", 2027, undefined, { readableEventIds: [VISIBLE] });
  const dialect = new PgDialect();
  const current = dialect.sqlToQuery(queries.where.mock.calls[0][0]);
  expect(current.sql).toContain('("documents"."event_id" is null or "documents"."event_id" in');
  expect(current.params).toContain(VISIBLE);
  await memberDocumentPage("camp-id", "member-id", 2027, undefined, { readableEventIds: [] });
  const none = dialect.sqlToQuery(queries.where.mock.calls[1][0]);
  expect(none.sql).toContain('"documents"."event_id" is null');
  expect(none.sql).not.toContain(" in (");
});

it("keeps one signature per document, preferring the selected event's", async () => {
  const EVENT = "33333333-3333-4333-8333-333333333333";
  const doc = {
    id: "doc-1",
    name: "Waiver",
    description: null,
    documentType: "waiver",
    deadline: null,
    filePath: null,
    externalUrl: null,
    content: null,
  };
  queries.orderBy.mockResolvedValueOnce([
    { document: doc, signatureId: "legacy", signedAt: "2026-01-01", signatureEventId: null },
    { document: doc, signatureId: "event", signedAt: "2027-01-01", signatureEventId: EVENT },
  ]);
  const page = await memberDocumentPage("camp-id", "member-id", 2027, EVENT);
  expect(page.documents).toHaveLength(1);
  expect(page.documents[0]).toMatchObject({ signatureId: "event", isSigned: true });
});
