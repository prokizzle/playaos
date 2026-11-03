import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  viewer: vi.fn(),
  members: vi.fn(),
  campYears: vi.fn(),
  duesWhere: vi.fn(),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mocks.viewer, findMany: mocks.members },
      memberCampYears: { findMany: mocks.campYears },
    },
    select: () => ({ from: () => ({ where: mocks.duesWhere }) }),
  },
}));
vi.mock("@playa-os/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db/queries")>()),
  getAdminTeamNamesByProfile: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2026) }));

import DirectoryPage from "./page";

function memberPredicate() {
  return new PgDialect().sqlToQuery(mocks.members.mock.calls[0][0].where as SQL);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ profileId: "viewer-1", orgId: "org-1" });
  mocks.viewer.mockResolvedValue({ role: "admin" });
  mocks.members.mockResolvedValue([]);
  mocks.campYears.mockResolvedValue([]);
  mocks.duesWhere.mockReturnValue({ limit: vi.fn().mockResolvedValue([{ hasPaidBaseDues: true }]) });
});

describe("directory page name search", () => {
  it("uses the shared name predicate with tenant/role/test-account restrictions and no private email search", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: "  José%_  " }) });
    const query = memberPredicate();
    expect(query.sql).toContain("word_similarity");
    expect(query.sql).toContain("immutable_unaccent");
    expect(query.sql).toContain('"profiles"."org_id"');
    expect(query.sql).toContain('"profiles"."role"');
    expect(query.sql).toContain('"profiles"."is_test_account"');
    expect(query.sql).not.toContain('"profiles"."email"');
    expect(query.sql).not.toContain("José");
    expect(query.params).toContain("org-1");
    expect(query.params).toContain("José%_");
    expect(query.params.filter((value) => value === "José%_")).toHaveLength(2);
  });

  it("ignores a repeated q parameter instead of throwing", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: ["Jose", "Ana"] }) });
    expect(memberPredicate().sql).not.toContain("word_similarity");
  });

  it("omits blank search and keeps the attendance restriction", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: "   ", filter: "attending" }) });
    const query = memberPredicate();
    expect(query.sql).not.toContain("word_similarity");
    expect(query.params).toContain("00000000-0000-0000-0000-000000000000");
    expect(query.params).toContain("org-1");
  });

  it("scopes the member dues gate to the viewer's camp before searching", async () => {
    mocks.viewer.mockResolvedValue({ role: "member" });
    await DirectoryPage({ searchParams: Promise.resolve({ q: "Jose" }) });
    const query = new PgDialect().sqlToQuery(mocks.duesWhere.mock.calls[0][0] as SQL);
    expect(query.sql).toContain('"member_dues_status"."org_id"');
    expect(query.params).toContain("viewer-1");
    expect(query.params).toContain("org-1");
  });
});
