import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { docs, signatures, profile, pastWhere } = vi.hoisted(() => ({
  docs: vi.fn(),
  signatures: vi.fn(),
  profile: vi.fn(),
  pastWhere: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: { findMany: docs },
      documentSignatures: { findMany: signatures },
      profiles: { findFirst: profile },
    },
    select: () => {
      const chain = { leftJoin: () => chain, where: pastWhere };
      return { from: () => chain };
    },
  },
}));

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { fetchRequiredAndSignedDocs } from "../dashboard/queries/documents";
import { getMemberDocumentsData } from "./load-member-documents";

const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };

beforeEach(() => {
  for (const mock of [docs, signatures, profile, pastWhere]) mock.mockReset();
  docs.mockResolvedValue([]);
  signatures.mockResolvedValue([]);
  profile.mockResolvedValue({ name: "Member" });
  pastWhere.mockReturnValue({ orderBy: async () => [] });
});

it.each<[string, RenderableEventScope]>([
  ["annual", ANNUAL],
  ["event", eventScopeFixture({ id: "event-a" }, 2026)],
])("dashboard reminders on the %s path select only published active documents in the scope", async (_kind, scope) => {
  await fetchRequiredAndSignedDocs("self", "org-1", scope);
  const { sql, params } = new PgDialect().sqlToQuery(docs.mock.calls[0][0].where);
  expect(sql).toContain('"documents"."published_at" is not null');
  expect(params).toEqual(expect.arrayContaining(["org-1", 2026, true]));
});

it.each<[string, RenderableEventScope]>([
  ["annual", ANNUAL],
  ["event", eventScopeFixture({ id: "event-a" }, 2026)],
])("current and past member document lists on the %s path both exclude unpublished documents", async (_kind, scope) => {
  await getMemberDocumentsData("org-1", "self", scope);
  for (const where of [docs.mock.calls[0][0].where, pastWhere.mock.calls[0][0]]) {
    const { sql, params } = new PgDialect().sqlToQuery(where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(params).toContain("org-1");
  }
});
