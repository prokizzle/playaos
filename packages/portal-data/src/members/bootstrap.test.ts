import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { profile, campYear, documents, signatures, assignment, findMany, participation } = vi.hoisted(() => ({
  participation: vi.fn(),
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
    select: () => ({
      from: () => ({ innerJoin: () => ({ where: assignment }), leftJoin: () => ({ where: participation }) }),
    }),
  },
}));
vi.mock("../waivers/vars", () => ({
  getWaiverVars: vi.fn().mockResolvedValue({ campName: "Canonical Camp", eventYear: 2027 }),
}));
vi.mock("../gates/server", () => ({ fetchGateCheckInput: vi.fn() }));
const { profileFields, capability, applicability } = vi.hoisted(() => ({
  profileFields: vi.fn(),
  capability: vi.fn(),
  applicability: vi.fn(),
}));
vi.mock("./event-requirement-status", () => ({
  loadYearMainEventProfileFieldApplicability: profileFields,
  loadEventCapabilityContext: capability,
  profileFieldApplicability: applicability,
}));
const bootstrap = await import("./bootstrap");
const context = { orgId: "org-a", profileId: "self" };
const ANNUAL = { kind: "annual", year: 2027 } as const;
const EVENT = { kind: "event", eventId: "event-a", year: 2027 } as const;
type Scope = typeof ANNUAL | typeof EVENT;
const getMemberBootstrap = (ctx: typeof context, scope: Scope = ANNUAL) => bootstrap.getMemberBootstrap(ctx, scope);
const getMemberGatePlan = (ctx: typeof context, scope: Scope = ANNUAL) => bootstrap.getMemberGatePlan(ctx, scope);
beforeEach(async () => {
  vi.clearAllMocks();
  const { getWaiverVars } = await import("../waivers/vars");
  vi.mocked(getWaiverVars).mockReset().mockResolvedValue({ campName: "Canonical Camp", eventYear: 2027 });
  profile.mockResolvedValue({ id: "self", role: "member", onboardingPasswordDone: true });
  campYear.mockResolvedValue({ attendanceResponse: "attending", shelterWizardDone: false });
  assignment.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
  signatures.mockResolvedValue([]);
  documents.mockResolvedValue([]);
  profileFields.mockReset().mockResolvedValue(undefined);
  participation.mockReset().mockReturnValue({
    limit: vi
      .fn()
      .mockResolvedValue([{ attendanceResponse: "attending", transportMode: null, shelterWizardDone: false }]),
  });
  capability.mockReset().mockResolvedValue({ preset: "theme_camp" });
  applicability.mockReset().mockReturnValue({ dietary: false, tshirtSize: false });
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

it("renders each document's placeholders in its own scope, not the request's", async () => {
  // A 2027 event's list holds its own document and a legacy event-less waiver stamped 2026.
  const { getWaiverVars } = await import("../waivers/vars");
  vi.mocked(getWaiverVars).mockImplementation(async (_orgId, scope) => ({
    campName: "Canonical Camp",
    eventYear: scope.year,
  }));
  participation.mockReturnValue({
    limit: vi
      .fn()
      .mockResolvedValue([{ attendanceResponse: "attending", transportMode: null, shelterWizardDone: true }]),
  });
  documents.mockResolvedValue([
    { id: "own", content: "Waiver {{eventYear}}", eventId: "event-a", year: null },
    { id: "legacy", content: "Waiver {{eventYear}}", eventId: null, year: 2026 },
  ]);

  const result = await getMemberBootstrap(context, EVENT);

  expect(result.unsignedDocuments.map((row) => [row.id, row.content])).toEqual([
    ["own", "Waiver 2027"],
    ["legacy", "Waiver 2026"],
  ]);
  expect(getWaiverVars).toHaveBeenCalledWith("org-a", { kind: "event", eventId: "event-a", year: 2027 });
  expect(getWaiverVars).toHaveBeenCalledWith("org-a", { kind: "annual", year: 2026 });
  expect(result.unsignedDocuments[0]).not.toHaveProperty("year");
  expect(result.unsignedDocuments[0]).not.toHaveProperty("eventId");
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

describe("member bootstrap on an event (ADR-132)", () => {
  const dialect = new PgDialect();

  it("reads the event's participation, capability, shelter, documents and signatures, not the year's", async () => {
    documents.mockResolvedValue([{ id: "a-waiver", content: "Terms" }]);
    const result = await getMemberBootstrap(context, EVENT);
    expect(result.year).toBe(2027);
    expect(result.campYear).toMatchObject({ attendanceResponse: "attending" });
    expect(campYear).not.toHaveBeenCalled();
    expect(profileFields).not.toHaveBeenCalled();
    expect(capability).toHaveBeenCalledWith("org-a", "event-a");
    expect(dialect.sqlToQuery(participation.mock.calls[0][0]).params).toEqual([
      "org-a",
      "event-a",
      "self",
      ...MEMBER_VISIBLE_PARTICIPATION_STATUSES,
    ]);

    const shelter = dialect.sqlToQuery(assignment.mock.calls[0][0]);
    expect(shelter.sql).toContain('"shelters"."event_id" = $');
    expect(shelter.sql).toContain('"shelter_assignments"."event_id" = $');
    expect(shelter.sql).not.toContain('"shelters"."year"');

    // The portal's gate rule: A's own, plus the year's reusable (event-less) documents for a member
    // with an application to A or a member-visible participation in it (playa-0i3qp.11.106).
    const docs = dialect.sqlToQuery(documents.mock.calls[0][0].where);
    expect(docs.sql).toContain(
      '("documents"."event_id" = $2 or ("documents"."event_id" is null and "documents"."year" = $3 and (exists (select 1 from "applications" as gate_app where gate_app.org_id = $4 and gate_app.event_id = $5 and gate_app.user_id = $6) or exists (select 1 from "event_participations" as gate_part where gate_part.org_id = $7 and gate_part.event_id = $8 and gate_part.profile_id = $9 and gate_part.status in ($10, $11, $12, $13))))',
    );
    expect(docs.params).toEqual(expect.arrayContaining(["org-a", "event-a", 2027, "self"]));
    // Only a signature made for event A satisfies it, never a same-year event B one.
    const signed = dialect.sqlToQuery(signatures.mock.calls[0][0].where);
    expect(signed.sql).toContain('"document_signatures"."event_id" = $');
    // The member's own signature, or an embed one on their application (memberOwnsSignature).
    expect(signed.sql).toContain('"document_signatures"."user_id" is null and exists');
    expect(signed.params).toEqual(["org-a", "self", "org-a", "self", "event-a"]);
  });

  it("takes the event's profile-field applicability", async () => {
    applicability.mockReturnValue({ dietary: true, tshirtSize: false });
    const ids = (await getMemberGatePlan(context, EVENT)).steps
      .find((step) => step.id === "profile")
      ?.requirements.map((r) => r.id);
    expect(applicability).toHaveBeenCalledWith({ preset: "theme_camp" });
    expect(ids).toContain("dietary_restrictions");
    expect(ids).not.toContain("tshirt_size");
  });

  it("gives a member with no participation in the event no camp state", async () => {
    participation.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
    const result = await getMemberBootstrap(context, EVENT);
    expect(result.campYear).toBeNull();
    expect(result.gates.nextGate).toBe("attendance");
  });

  it.each(["declined", "cancelled"])(
    "treats a %s participation as none: its kept answers never complete a gate",
    async (status) => {
      // The status filter keeps the row out; the read returns nothing for it.
      participation.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });
      const result = await getMemberBootstrap(context, EVENT);
      const read = dialect.sqlToQuery(participation.mock.calls[0][0]);
      expect(read.sql).toContain('"event_participations"."status" in');
      expect(read.params).not.toContain(status);
      expect(result.campYear).toBeNull();
      expect(result.gates.nextGate).toBe("attendance");
    },
  );

  it("asks for a legacy event-less waiver of the source camp year until it is signed for the event", async () => {
    // memberDocumentScope returns the legacy waiver; only an event-A signature satisfies it.
    documents.mockResolvedValue([{ id: "legacy-waiver", content: "Terms" }]);
    signatures.mockResolvedValue([]);
    const unsigned = await getMemberBootstrap(context, EVENT);
    expect(unsigned.gates.steps.find((step) => step.id === "documents")?.status).toBe("pending");
    expect(unsigned.unsignedDocuments.map((row) => row.id)).toEqual(
      unsigned.gates.nextGate === "documents" ? ["legacy-waiver"] : [],
    );
    signatures.mockResolvedValue([{ documentId: "legacy-waiver" }]);
    const signed = await getMemberBootstrap(context, EVENT);
    expect(signed.gates.steps.find((step) => step.id === "documents")?.status).toBe("complete");
  });

  it("interpolates legal text with the event's variables", async () => {
    documents.mockResolvedValue([{ id: "waiver", content: "{{campName}}", eventId: "event-a", year: null }]);
    await getMemberBootstrap(context, EVENT);
    const { getWaiverVars } = await import("../waivers/vars");
    expect(getWaiverVars).toHaveBeenCalledWith("org-a", EVENT);
  });
});
