import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  profile: vi.fn().mockResolvedValue({ firstName: "Ada", lastName: "Member" }),
  past: vi.fn().mockResolvedValue([]),
  join: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn().mockResolvedValue([]),
  org: vi.fn().mockResolvedValue({ name: "Camp Waffle", settings: {} }),
  document: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: queries.profile },
      organizations: { findFirst: queries.org },
      documents: { findFirst: queries.document },
    },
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

vi.mock("./member-past-resources", () => ({
  listMemberPastResources: queries.past,
  pastResourceReadableByMember: vi.fn(),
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
  expect(current.sql).toContain('"published_at" is not null');
  expect(current.sql).toContain('"is_active" =');
  expect(current.params).toEqual(expect.arrayContaining(["camp-id", 2027, true]));
  // Past resources: the shared rule, on the annual path with no current event (playa-0i3qp.11.2.68).
  expect(queries.past).toHaveBeenCalledWith("camp-id", "member-id", { year: 2027, currentEventId: null });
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
  // Earlier years' resources exclude this event's own; only this event's or legacy signatures count.
  expect(queries.past).toHaveBeenLastCalledWith("camp-id", "member-id", { year: 2027, currentEventId: EVENT });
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

it("returns past resources grouped by year with their event id and name", async () => {
  const row = (id: string, year: number, eventId: string | null, eventName: string | null, extra = {}) => ({
    id,
    name: `Doc ${id}`,
    description: null,
    filePath: `${id}.pdf`,
    externalUrl: null,
    content: null,
    year,
    eventId,
    eventName,
    ...extra,
  });
  queries.past.mockResolvedValueOnce([
    row("a", 2026, "ev-1", "Burn"),
    row("b", 2026, null, null, { filePath: null, externalUrl: "https://x" }),
    row("c", 2025, "ev-2", "Regional"),
  ]);
  const page = await memberDocumentPage("camp-id", "member-id", 2027);
  const shaped = (id: string, eventId: string | null, eventName: string | null, extra = {}) => ({
    id,
    name: `Doc ${id}`,
    description: null,
    filePath: `${id}.pdf`,
    externalUrl: null,
    htmlContent: null,
    eventId,
    eventName,
    ...extra,
  });
  expect(page.pastYearGroups).toEqual([
    {
      year: 2026,
      documents: [shaped("a", "ev-1", "Burn"), shaped("b", null, null, { filePath: null, externalUrl: "https://x" })],
    },
    { year: 2025, documents: [shaped("c", "ev-2", "Regional")] },
  ]);
});

it("renders every past body from the loaded rows, reading the org once however many there are", async () => {
  const body = (id: string, year: number) => ({
    id,
    name: `Rules ${id}`,
    description: null,
    filePath: null,
    externalUrl: null,
    content: {
      title: `Rules ${id}`,
      sections: [
        { id: `s-${id}`, heading: "Year", body: "{{campName}} {{eventYear}}", format: "html", required: true },
      ],
    },
    year,
    eventId: null,
    eventName: null,
  });
  const reads = async (rows: ReturnType<typeof body>[]) => {
    queries.org.mockClear();
    queries.document.mockClear();
    queries.past.mockResolvedValueOnce(rows);
    const page = await memberDocumentPage("camp-id", "member-id", 2027);
    return { page, org: queries.org.mock.calls.length, documents: queries.document.mock.calls.length };
  };
  const one = await reads([body("a", 2026)]);
  const many = await reads([body("a", 2026), body("b", 2026), body("c", 2025), body("d", 2024)]);
  expect(one).toMatchObject({ org: 1, documents: 0 });
  expect(many).toMatchObject({ org: 1, documents: 0 });
  const html = many.page.pastYearGroups.flatMap((group) => group.documents.map((doc) => doc.htmlContent));
  expect(html[2]).toContain("Camp Waffle 2025");
});

it("reads no org when the page has no body to render", async () => {
  queries.org.mockClear();
  await memberDocumentPage("camp-id", "member-id", 2027);
  expect(queries.org).not.toHaveBeenCalled();
});
