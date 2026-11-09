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
vi.mock("../waivers/vars", () => ({
  getWaiverVars: vi.fn().mockResolvedValue({ campName: "Canonical Camp", eventYear: 2027 }),
}));
vi.mock("../gates/server", () => ({ fetchGateCheckInput: vi.fn() }));
const { profileFields } = vi.hoisted(() => ({ profileFields: vi.fn() }));
vi.mock("./event-requirement-status", () => ({ loadYearMainEventProfileFieldApplicability: profileFields }));
const { getMemberBootstrap, getMemberGatePlan } = await import("./bootstrap");
const context = { orgId: "org-a", profileId: "self" };
beforeEach(() => {
  vi.clearAllMocks();
  profile.mockResolvedValue({ id: "self", role: "member", onboardingPasswordDone: true });
  campYear.mockResolvedValue({ attendanceResponse: "attending", shelterWizardDone: false });
  assignment.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
  signatures.mockResolvedValue([]);
  documents.mockResolvedValue([]);
  profileFields.mockReset().mockResolvedValue(undefined);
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
  it("skips camp-preparation reads after explicit non-attendance", async () => {
    campYear.mockResolvedValue({ attendanceResponse: "not_attending" });
    expect((await getMemberBootstrap(context)).unsignedDocuments).toEqual([]);
    expect(documents).not.toHaveBeenCalled();
    expect(signatures).not.toHaveBeenCalled();
  });
  it.each([null, "undecided"])(
    "counts outstanding agreements before attendance is confirmed (%s)",
    async (attendanceResponse) => {
      campYear.mockResolvedValue({ attendanceResponse });
      documents.mockResolvedValue([{ id: "required", content: "Terms" }]);
      const result = await getMemberBootstrap(context);
      expect(result.gates.nextGate).toBe("attendance");
      expect(result.gates.steps.find((step) => step.id === "documents")?.status).toBe("pending");
    },
  );
  it("moves beyond documents after the final stored signature without a completion write", async () => {
    profile.mockResolvedValue({ id: "self", role: "member", onboardingPasswordDone: true });
    documents.mockResolvedValue([
      { id: "contract", content: "Terms" },
      { id: "waiver", content: "Waiver" },
    ]);
    signatures.mockResolvedValue([{ documentId: "contract" }]);
    expect((await getMemberBootstrap(context)).gates.nextGate).toBe("documents");
    signatures.mockResolvedValue([{ documentId: "contract" }, { documentId: "waiver" }]);
    const complete = await getMemberBootstrap(context);
    expect(complete.unsignedDocuments).toEqual([]);
    expect(complete.gates.nextGate).toBe("profile");
  });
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
  const signingParameter = sql.match(/"documents"\."requires_esignature" = \$(\d+)/);
  expect(signingParameter).not.toBeNull();
  expect(params[Number(signingParameter?.[1]) - 1]).toBe(true);
  expect(params).toEqual(expect.arrayContaining(["org-a", 2027, true, "required", "waiver"]));
});

it("returns gate status without rendering malformed required content", async () => {
  documents.mockResolvedValue([{ id: "broken", content: { sections: [] } }]);
  expect((await getMemberGatePlan(context)).nextGate).toBe("documents");
});
it.each([null, "undecided"])(
  "keeps attendance available before malformed document content (%s)",
  async (attendanceResponse) => {
    campYear.mockResolvedValue({ attendanceResponse });
    documents.mockResolvedValue([{ id: "broken", content: { sections: [] } }]);
    const result = await getMemberBootstrap(context);
    expect(result.gates.nextGate).toBe("attendance");
    expect(result.gates.steps.find((step) => step.id === "documents")?.status).toBe("pending");
    expect(result.unsignedDocuments).toEqual([]);
  },
);
it("keeps account acknowledgement available before malformed document content", async () => {
  profile.mockResolvedValue({ id: "self", role: "member", onboardingPasswordDone: false });
  documents.mockResolvedValue([{ id: "broken", content: { sections: [] } }]);
  const result = await getMemberBootstrap(context);
  expect(result.gates.nextGate).toBe("account");
  expect(result.unsignedDocuments).toEqual([]);
});

it("keeps an external-only legal document available for review", async () => {
  documents.mockResolvedValue([
    { id: "external", content: null, filePath: null, externalUrl: "https://terms.example/waiver" },
  ]);
  const result = await getMemberBootstrap(context);
  expect(result.unsignedDocuments[0].externalUrl).toBe("https://terms.example/waiver");
  const columns = documents.mock.calls[0][0].columns;
  expect(columns.externalUrl).toBe(true);
});
it("interpolates legal text from the authenticated camp and canonical year", async () => {
  documents.mockResolvedValue([
    {
      id: "waiver",
      content: {
        title: "{{campName}} {{eventYear}}",
        sections: [{ id: "terms", heading: "{{campName}} terms", body: "For {{eventYear}}", required: true }],
      },
    },
  ]);
  const result = await getMemberBootstrap(context);
  expect(result.unsignedDocuments[0].content).toMatchObject({
    title: "Canonical Camp 2027",
    sections: [{ heading: "Canonical Camp terms", body: "For 2027" }],
  });
  const { getWaiverVars } = await import("../waivers/vars");
  expect(getWaiverVars).toHaveBeenCalledWith("org-a", { kind: "annual", year: 2027 });
});

describe("member gate plan profile fields", () => {
  const profileRequirementIds = async () =>
    (await getMemberGatePlan(context)).steps.find((step) => step.id === "profile")?.requirements.map((r) => r.id);

  it("asks for dietary and shirt size when the year's main event is a camp", async () => {
    profileFields.mockResolvedValue({ dietary: true, tshirtSize: true });
    expect(await profileRequirementIds()).toEqual(expect.arrayContaining(["dietary_restrictions", "tshirt_size"]));
    expect(profileFields).toHaveBeenCalledWith("org-a", 2027);
  });

  it("asks for neither when the year's main event is a nonprofit event", async () => {
    profileFields.mockResolvedValue({ dietary: false, tshirtSize: false });
    const ids = await profileRequirementIds();
    expect(ids).not.toContain("dietary_restrictions");
    expect(ids).not.toContain("tshirt_size");
    expect(ids).toEqual(expect.arrayContaining(["name", "phone", "emergency_contact", "transport_mode"]));
  });

  it("keeps requiring both when the year has no single main event", async () => {
    expect(await profileRequirementIds()).toEqual(expect.arrayContaining(["dietary_restrictions", "tshirt_size"]));
  });
});
