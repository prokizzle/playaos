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
    select: () => ({ from: () => ({ where: pastWhere }) }),
  },
}));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: async () => 2026 }));

import { fetchRequiredAndSignedDocs } from "../dashboard/queries/documents";
import { getMemberDocumentsData } from "./load-member-documents";

beforeEach(() => {
  vi.clearAllMocks();
  docs.mockResolvedValue([]);
  signatures.mockResolvedValue([]);
  profile.mockResolvedValue({ name: "Member" });
  pastWhere.mockReturnValue({ orderBy: async () => [] });
});

it("dashboard reminders select only published active documents in the camp year", async () => {
  await fetchRequiredAndSignedDocs("self", "org-1", 2026);
  const { sql, params } = new PgDialect().sqlToQuery(docs.mock.calls[0][0].where);
  expect(sql).toContain('"documents"."published_at" is not null');
  expect(params).toEqual(expect.arrayContaining(["org-1", 2026, true]));
});

it("current and past member document lists both exclude unpublished documents", async () => {
  await getMemberDocumentsData("org-1", "self");
  for (const where of [docs.mock.calls[0][0].where, pastWhere.mock.calls[0][0]]) {
    const { sql, params } = new PgDialect().sqlToQuery(where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(params).toContain("org-1");
  }
});
