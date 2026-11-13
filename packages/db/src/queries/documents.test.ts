import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { findMany, findFirst, insertValues } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  insertValues: vi.fn(),
}));
vi.mock("../client", () => ({
  dbAdmin: {
    query: { documents: { findMany, findFirst } },
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        insertValues(values);
        return { returning: async () => [{ id: "doc-1", ...values }] };
      },
    }),
  },
}));

import { createDocument, getPublishedDocumentById, listDocuments, listPublishedDocuments } from "./documents";

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  findFirst.mockReset().mockResolvedValue(undefined);
  insertValues.mockReset();
});

it("listDocuments reads an event's documents plus the year's shared (unscoped) ones", async () => {
  await listDocuments("org-1", { eventId: "event-1", year: 2026 });
  await listDocuments("org-1", { eventId: "event-1" });
  await listDocuments("org-1", { year: 2026 });
  const eventQuery = new PgDialect().sqlToQuery(findMany.mock.calls[0][0].where);
  expect(eventQuery.sql).toContain('"documents"."event_id" =');
  expect(eventQuery.sql).toContain('"documents"."event_id" is null');
  expect(eventQuery.params).toEqual(["org-1", "event-1", 2026]);
  const eventOnly = new PgDialect().sqlToQuery(findMany.mock.calls[1][0].where);
  expect(eventOnly.sql).not.toContain('"documents"."year" =');
  expect(eventOnly.params).toEqual(["org-1", "event-1"]);
  const yearQuery = new PgDialect().sqlToQuery(findMany.mock.calls[2][0].where);
  expect(yearQuery.sql).toContain('"documents"."year" =');
  expect(yearQuery.params).toEqual(["org-1", 2026]);
});

it("listDocuments annualOnly keeps only the year-scoped rows and is ignored on the event path", async () => {
  await listDocuments("org-1", { year: 2019, annualOnly: true });
  await listDocuments("org-1", { eventId: "event-1", annualOnly: true });
  const annual = new PgDialect().sqlToQuery(findMany.mock.calls[0][0].where);
  expect(annual.sql).toContain('"documents"."year" =');
  expect(annual.sql).toContain('"documents"."event_id" is null');
  expect(annual.params).toEqual(["org-1", 2019]);
  const event = new PgDialect().sqlToQuery(findMany.mock.calls[1][0].where);
  expect(event.sql).not.toContain("is null");
  expect(event.params).toEqual(["org-1", "event-1"]);
});

it("member detail hides a draft event's document only when asked (playa-0i3qp.11.138)", async () => {
  await getPublishedDocumentById("doc-1", "org-1");
  await getPublishedDocumentById("doc-1", "org-1", { hideDraftEvents: true });
  const plain = new PgDialect().sqlToQuery(findFirst.mock.calls[0][0].where).sql;
  const hidden = new PgDialect().sqlToQuery(findFirst.mock.calls[1][0].where).sql;
  expect(plain).not.toContain('"events"');
  expect(hidden).toContain('"documents"."event_id" is null');
  expect(hidden).toContain('"documents"."event_id" not in (select "id" from "events"');
});

it("createDocument writes the event id, and null when none is given", async () => {
  const base = { orgId: "org-1", name: "Waiver", documentType: "waiver", year: 2026 };
  await createDocument({ ...base, eventId: "event-1" });
  await createDocument(base);
  expect(insertValues.mock.calls[0][0]).toMatchObject({ eventId: "event-1", year: 2026 });
  expect(insertValues.mock.calls[1][0]).toMatchObject({ eventId: null, year: 2026 });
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
