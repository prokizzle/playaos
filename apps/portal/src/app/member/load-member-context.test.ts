import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockProfile, mockOrg, mockQuestionnaire, mockDocs, mockSigs, mockReadiness } = vi.hoisted(() => ({
  mockProfile: vi.fn(),
  mockOrg: vi.fn(),
  mockQuestionnaire: vi.fn(),
  mockDocs: vi.fn(),
  mockSigs: vi.fn(),
  mockReadiness: vi.fn(),
}));

vi.mock("@playa-os/portal-data/members/event-readiness", () => ({
  getMemberEventReadiness: (...args: unknown[]) => mockReadiness(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockProfile },
      organizations: { findFirst: mockOrg },
      campSettings: { findFirst: mockQuestionnaire },
      documents: { findMany: mockDocs },
      documentSignatures: { findMany: mockSigs },
    },
  },
}));

// isNotAttending is a pure helper — use the real implementation.

import { loadMemberContext } from "./load-member-context";

describe("loadMemberContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProfile.mockResolvedValue({ role: "member", name: "A", email: "a@x.com" });
    mockReadiness.mockResolvedValue({
      participation: { attendanceResponse: "attending" },
      campDetails: { shelterWizardDone: false },
      campLogisticsEnabled: false,
      requirements: [],
      hasConfirmedShelter: false,
    });
    mockOrg.mockResolvedValue({ name: "Camp", logoUrl: null, heroUrl: null });
    mockQuestionnaire.mockResolvedValue(undefined);
    mockDocs.mockResolvedValue([]);
    mockSigs.mockResolvedValue([]);
  });

  it("loads only published active required documents for the selected event", async () => {
    await loadMemberContext("user-1", "org-1", "event-1");
    const { sql, params } = new PgDialect().sqlToQuery(mockDocs.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-1", true]));
  });

  it("loads unsigned docs only for an attending member", async () => {
    mockDocs.mockResolvedValueOnce([
      { id: "d1", name: "Waiver", description: null, content: null, requiresEsignature: true },
    ]);
    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.unsignedDocs).toHaveLength(1);
    expect(ctx.unsignedDocs[0]).toMatchObject({ id: "d1", requires_esignature: true });
    expect(ctx.eventReadiness?.hasConfirmedShelter).toBe(false);
    expect(ctx.errors.profile).toBeNull();
  });

  it("loads the selected event readiness while documents load", async () => {
    const { promise: docsPending, resolve: releaseDocs } = Promise.withResolvers<unknown[]>();
    mockDocs.mockReturnValueOnce(docsPending);
    const pending = loadMemberContext("user-1", "org-1", "event-1");
    await vi.waitFor(() => expect(mockDocs).toHaveBeenCalled());

    expect(mockReadiness).toHaveBeenCalledWith({ orgId: "org-1", eventId: "event-1", profileId: "user-1" });

    releaseDocs([]);
    const ctx = await pending;
    expect(ctx.eventReadiness?.participation.attendanceResponse).toBe("attending");
  });

  it("reports a readiness failure instead of throwing, and skips the document gate", async () => {
    const failure = new Error("readiness unavailable");
    mockReadiness.mockRejectedValueOnce(failure);

    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.errors.eventReadiness).toBe(failure);
    expect(ctx.eventReadiness).toBeNull();
    expect(mockDocs).not.toHaveBeenCalled();
  });

  it("filters out already-signed documents", async () => {
    mockDocs.mockResolvedValueOnce([
      { id: "d1", name: "A", description: null, content: null, requiresEsignature: true },
      { id: "d2", name: "B", description: null, content: null, requiresEsignature: true },
    ]);
    mockSigs.mockResolvedValueOnce([{ documentId: "d1", eventId: "event-1" }]);

    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.unsignedDocs.map((d) => d.id)).toEqual(["d2"]);
  });

  it("skips the doc + shelter fetches for a member who is not attending", async () => {
    mockReadiness.mockResolvedValueOnce({
      participation: { attendanceResponse: "not_attending" },
      campDetails: null,
      campLogisticsEnabled: false,
      requirements: [],
      hasConfirmedShelter: false,
    });

    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.unsignedDocs).toEqual([]);
    expect(mockDocs).not.toHaveBeenCalled();
  });

  it("skips camp-prep fetches for an applicant", async () => {
    mockProfile.mockResolvedValueOnce({ role: "applicant", name: "A", email: "a@x.com" });

    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.unsignedDocs).toEqual([]);
    expect(mockDocs).not.toHaveBeenCalled();
  });

  it("captures a profile read failure without throwing (non-blocking)", async () => {
    mockProfile.mockRejectedValueOnce(new Error("db down"));

    const ctx = await loadMemberContext("user-1", "org-1", "event-1");

    expect(ctx.profile).toBeNull();
    expect(ctx.errors.profile).toBeInstanceOf(Error);
  });

  it("throws when the required-documents query fails (blocking)", async () => {
    mockDocs.mockRejectedValueOnce(new Error("docs query failed"));

    await expect(loadMemberContext("user-1", "org-1", "event-1")).rejects.toThrow("docs query failed");
  });
});
