import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { profile, campYear, documents, signatures, assignment, findMany } = vi.hoisted(() => ({
  profile: vi.fn(),
  campYear: vi.fn(),
  documents: vi.fn(),
  signatures: vi.fn(),
  assignment: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: profile },
      memberCampYears: { findFirst: campYear, findMany },
      documents: { findMany: documents },
      documentSignatures: { findMany: signatures },
    },
    select: () => ({ from: () => ({ innerJoin: () => ({ where: assignment }) }) }),
  },
}));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2027) }));
vi.mock("../gates/server", () => ({ fetchGateCheckInput: vi.fn() }));
const { getMemberBootstrap } = await import("./bootstrap");
const context = { orgId: "org-a", profileId: "self" };
beforeEach(() => {
  vi.clearAllMocks();
  profile.mockResolvedValue({ id: "self", role: "member" });
  campYear.mockResolvedValue({ attendanceResponse: "attending", shelterWizardDone: false });
  assignment.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
  signatures.mockResolvedValue([]);
  documents.mockResolvedValue([]);
});
describe("member bootstrap query", () => {
  it("scopes self profile, camp year, signatures and assignments to organization and acting member", async () => {
    await getMemberBootstrap(context);
    const dialect = new PgDialect();
    for (const query of [profile, campYear, signatures]) {
      const { params } = dialect.sqlToQuery(query.mock.calls[0][0].where);
      expect(params).toContain("org-a");
      expect(params).toContain("self");
    }
    expect(dialect.sqlToQuery(campYear.mock.calls[0][0].where).params).toContain(2027);
    expect(dialect.sqlToQuery(assignment.mock.calls[0][0]).params).toEqual(
      expect.arrayContaining(["org-a", "self", 2027, "confirmed"]),
    );
    expect(profile.mock.calls[0][0].columns).not.toHaveProperty("calendarFeedToken");
  });
  it.each([null, "undecided", "not_attending"])(
    "skips signing reads before explicit attending response (%s)",
    async (attendanceResponse) => {
      campYear.mockResolvedValue({ attendanceResponse });
      expect((await getMemberBootstrap(context)).unsignedDocuments).toEqual([]);
      expect(documents).not.toHaveBeenCalled();
      expect(signatures).not.toHaveBeenCalled();
    },
  );
  it("does not return signed required documents", async () => {
    documents.mockResolvedValue([
      { id: "signed", content: null },
      { id: "unsigned", content: "<p>Terms</p>" },
    ]);
    signatures.mockResolvedValue([{ documentId: "signed" }]);
    expect((await getMemberBootstrap(context)).unsignedDocuments.map((row) => row.id)).toEqual(["unsigned"]);
  });
  it("fails closed for malformed structured required documents", async () => {
    documents.mockResolvedValue([{ id: "broken", content: { sections: [] } }]);
    await expect(getMemberBootstrap(context)).rejects.toThrow("Invalid required document content: broken");
  });
});

it("offers only published active required documents that the signing service accepts", async () => {
  await getMemberBootstrap(context);
  const { sql, params } = new PgDialect().sqlToQuery(documents.mock.calls[0][0].where);
  expect(sql).toContain('"documents"."published_at" is not null');
  expect(sql).toContain('"documents"."is_active"');
  expect(params).toEqual(expect.arrayContaining(["org-a", 2027, true, "required"]));
});
