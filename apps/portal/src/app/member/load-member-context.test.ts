import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockProfile, mockCampYear, mockOrg, mockQuestionnaire, mockDocs, mockSigs, mockSelect } = vi.hoisted(() => ({
  mockProfile: vi.fn(),
  mockCampYear: vi.fn(),
  mockOrg: vi.fn(),
  mockQuestionnaire: vi.fn(),
  mockDocs: vi.fn(),
  mockSigs: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockProfile },
      memberCampYears: { findFirst: mockCampYear },
      organizations: { findFirst: mockOrg },
      campSettings: { findFirst: mockQuestionnaire },
      documents: { findMany: mockDocs },
      documentSignatures: { findMany: mockSigs },
    },
    select: mockSelect,
  },
}));

// isNotAttending is a pure helper — use the real implementation.

import { loadMemberContext } from "./load-member-context";

function setShelterRows(rows: { id: string }[]) {
  mockSelect.mockImplementation(() => {
    const builder = Object.assign(Promise.resolve(rows), {
      from: () => builder,
      innerJoin: () => builder,
      where: () => builder,
      limit: () => Promise.resolve(rows),
    });
    return builder;
  });
}

describe("loadMemberContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProfile.mockResolvedValue({ role: "member", name: "A", email: "a@x.com" });
    mockCampYear.mockResolvedValue({ attendanceResponse: "attending", shelterWizardDone: false });
    mockOrg.mockResolvedValue({ name: "Camp", logoUrl: null, heroUrl: null });
    mockQuestionnaire.mockResolvedValue(undefined);
    mockDocs.mockResolvedValue([]);
    mockSigs.mockResolvedValue([]);
    setShelterRows([]);
  });

  it("loads only published active required documents for the acting camp and year", async () => {
    await loadMemberContext("user-1", "org-1", 2026);
    const { sql, params } = new PgDialect().sqlToQuery(mockDocs.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2026, true]));
  });

  it("loads unsigned docs and checks shelter for an attending member", async () => {
    mockDocs.mockResolvedValueOnce([
      { id: "d1", name: "Waiver", description: null, content: null, requiresEsignature: true },
    ]);
    setShelterRows([{ id: "s1" }]);

    const ctx = await loadMemberContext("user-1", "org-1", 2026);

    expect(ctx.unsignedDocs).toHaveLength(1);
    expect(ctx.unsignedDocs[0]).toMatchObject({ id: "d1", requires_esignature: true });
    expect(ctx.hasConfirmedShelter).toBe(true);
    expect(ctx.errors.profile).toBeNull();
  });

  it("starts the shelter query while the document query is still pending", async () => {
    const { promise: docsPending, resolve: releaseDocs } = Promise.withResolvers<unknown[]>();
    mockDocs.mockReturnValueOnce(docsPending);
    setShelterRows([{ id: "s1" }]);

    const pending = loadMemberContext("user-1", "org-1", 2026);
    await vi.waitFor(() => expect(mockDocs).toHaveBeenCalled());

    // The serial version only built the shelter query after the documents resolved.
    expect(mockSelect).toHaveBeenCalled();

    releaseDocs([]);
    const ctx = await pending;
    expect(ctx.hasConfirmedShelter).toBe(true);
  });

  it("filters out already-signed documents", async () => {
    mockDocs.mockResolvedValueOnce([
      { id: "d1", name: "A", description: null, content: null, requiresEsignature: true },
      { id: "d2", name: "B", description: null, content: null, requiresEsignature: true },
    ]);
    mockSigs.mockResolvedValueOnce([{ documentId: "d1" }]);

    const ctx = await loadMemberContext("user-1", "org-1", 2026);

    expect(ctx.unsignedDocs.map((d) => d.id)).toEqual(["d2"]);
  });

  it("skips the doc + shelter fetches for a member who is not attending", async () => {
    mockCampYear.mockResolvedValueOnce({ attendanceResponse: "not_attending", shelterWizardDone: false });

    const ctx = await loadMemberContext("user-1", "org-1", 2026);

    expect(ctx.unsignedDocs).toEqual([]);
    expect(ctx.hasConfirmedShelter).toBe(false);
    expect(mockDocs).not.toHaveBeenCalled();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("skips camp-prep fetches for an applicant", async () => {
    mockProfile.mockResolvedValueOnce({ role: "applicant", name: "A", email: "a@x.com" });

    const ctx = await loadMemberContext("user-1", "org-1", 2026);

    expect(ctx.unsignedDocs).toEqual([]);
    expect(mockDocs).not.toHaveBeenCalled();
  });

  it("captures a profile read failure without throwing (non-blocking)", async () => {
    mockProfile.mockRejectedValueOnce(new Error("db down"));

    const ctx = await loadMemberContext("user-1", "org-1", 2026);

    expect(ctx.profile).toBeNull();
    expect(ctx.errors.profile).toBeInstanceOf(Error);
  });

  it("throws when the required-documents query fails (blocking)", async () => {
    mockDocs.mockRejectedValueOnce(new Error("docs query failed"));

    await expect(loadMemberContext("user-1", "org-1", 2026)).rejects.toThrow("docs query failed");
  });
});
