import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

// The scope year (2029, a legacy camp-year provenance) differs from the start date's year on
// purpose: the document's year must come from the resolved scope (ADR-132, playa-0i3qp.11.14).
const { RENDERED_SCOPE } = vi.hoisted(() => ({
  RENDERED_SCOPE: { kind: "event", event: { id: "event-1", startDate: "2030-08-01" }, year: 2029 },
}));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: vi.fn().mockResolvedValue(RENDERED_SCOPE),
}));

const { mockEventFeatures } = vi.hoisted(() => ({ mockEventFeatures: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-features", () => ({ getEffectiveEventFeatures: mockEventFeatures }));

// The archived-event checks are covered in lib/row-event-writable.test.ts and archived-writes.test.ts.
vi.mock("@/lib/row-event-writable", () => ({
  assertDocumentWritable: vi.fn().mockResolvedValue(undefined),
  assertDocumentDeletable: vi.fn().mockResolvedValue(undefined),
  assertSignatureWritable: vi.fn().mockResolvedValue(undefined),
}));

const mockDeleteFile = vi.fn();
const mockGetSignedDownloadUrl = vi.fn();
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
  getSignedDownloadUrl: (...args: unknown[]) => mockGetSignedDownloadUrl(...args),
}));

const mockFindFirst = vi.fn();
const mockProfileFindFirst = vi.fn();
const mockDeleteWhere = vi.fn();
const mockInsertValues = vi.fn();
const mockUpdateSet = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockProfileFindFirst(...args),
      },
    },
    insert: () => ({ values: mockInsertValues }),
    delete: () => ({ where: mockDeleteWhere }),
    update: () => ({ set: mockUpdateSet }),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminDocuments: vi.fn(),
    memberDocuments: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { createDocument, deleteDocument, getDocumentDownloadUrl, toggleDocumentActive } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockEventFeatures.mockReset().mockResolvedValue({ DocumentManagement: true });
  mockProfileFindFirst.mockReset().mockResolvedValue({ id: "profile-in-org" });
  mockDeleteWhere.mockResolvedValue([]);
  mockInsertValues.mockResolvedValue([]);
});

describe("getDocumentDownloadUrl", () => {
  it("requires admin context before signing a URL", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://example.supabase.co/signed/doc.pdf");

    await getDocumentDownloadUrl("11111111-1111-4111-8111-111111111111/doc.pdf");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("does not call storage when requireAdminContext rejects", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));

    await expect(getDocumentDownloadUrl("11111111-1111-4111-8111-111111111111/doc.pdf")).rejects.toThrow("Forbidden");
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("calls getSignedDownloadUrl with bucket 'documents' and filePath, returns { url }", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://example.supabase.co/signed/doc.pdf");

    const result = await getDocumentDownloadUrl("11111111-1111-4111-8111-111111111111/doc.pdf");

    expect(mockGetSignedDownloadUrl).toHaveBeenCalledWith("documents", "11111111-1111-4111-8111-111111111111/doc.pdf");
    expect(result).toEqual({ url: "https://example.supabase.co/signed/doc.pdf" });
  });

  it("returns error string when storage throws", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("Bucket access denied"));

    const result = await getDocumentDownloadUrl("11111111-1111-4111-8111-111111111111/doc.pdf");

    expect(result).toEqual({ error: "Bucket access denied" });
  });

  it("returns generic error message when non-Error is thrown", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockRejectedValueOnce("some string error");

    const result = await getDocumentDownloadUrl("11111111-1111-4111-8111-111111111111/doc.pdf");

    expect(result).toEqual({ error: "Failed to generate download URL" });
  });

  it("rejects a filePath that doesn't belong to a document in this org", async () => {
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await getDocumentDownloadUrl("other-org/doc.pdf");

    expect(mockFindFirst).toHaveBeenCalledTimes(1);
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
    expect(result).toEqual({ error: "Document not found" });
  });
});

describe("deleteDocument", () => {
  it("calls deleteFile with bucket 'documents' and filePath when doc has filePath", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: "11111111-1111-4111-8111-111111111111/doc.pdf" });
    mockDeleteFile.mockResolvedValueOnce(undefined);

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).toHaveBeenCalledWith("documents", "11111111-1111-4111-8111-111111111111/doc.pdf");
    expect(result).toEqual({ success: true, data: undefined });
  });

  it("skips deleteFile when doc has no filePath", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: null });

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, data: undefined });
  });

  it("continues DB cleanup even if deleteFile throws", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: "11111111-1111-4111-8111-111111111111/doc.pdf" });
    mockDeleteFile.mockRejectedValueOnce(new Error("Storage error"));

    const result = await deleteDocument("doc-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(3);
  });

  it("returns failure result when doc is not found in DB", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, error: "Document not found" });
  });
});

describe("document publication", () => {
  it("publishes an admin-created active document immediately", async () => {
    await createDocument("event-1", { name: "Camp guide", document_type: "resource", file_path: "org-1/guide.pdf" });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", year: 2029, isActive: true, publishedAt: expect.any(String) }),
    );
    expect(resolveRenderedEventScope).toHaveBeenCalledWith(expect.anything(), "event-1", "manage");
  });
  it("refuses an event whose own features disable document management, without writing", async () => {
    mockEventFeatures.mockResolvedValueOnce({ DocumentManagement: false });

    const result = await createDocument("event-1", { name: "Camp guide", document_type: "resource" });

    expect(result).toMatchObject({ success: false });
    expect(mockEventFeatures).toHaveBeenCalledWith("org-1", "event-1");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
  it("refuses the annual scope: a document belongs to an event", async () => {
    vi.mocked(resolveRenderedEventScope).mockResolvedValueOnce({ kind: "annual", year: 2030 } as never);
    const result = await createDocument("annual:2030", { name: "Camp guide", document_type: "resource" });
    expect(result).toMatchObject({ success: false, error: "Select an event before publishing a document." });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
  it("establishes publication when activating a document", async () => {
    await toggleDocumentActive("doc-1", true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: true, publishedAt: expect.anything() }),
    );
  });
  it("keeps publication history when deactivating a document", async () => {
    await toggleDocumentActive("doc-1", false);
    expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: false });
  });
});

describe("createDocument on an archived event (ADR-132 read-only)", () => {
  beforeEach(() => {
    // The rendered event was archived after the page rendered: the resolver refuses the write.
    vi.mocked(resolveRenderedEventScope).mockReset();
    vi.mocked(resolveRenderedEventScope).mockRejectedValue(new EventReadOnlyError());
  });

  afterEach(() => {
    vi.mocked(resolveRenderedEventScope).mockReset();
    vi.mocked(resolveRenderedEventScope).mockResolvedValue(RENDERED_SCOPE as never);
  });

  it("refuses with EVENT_READ_ONLY and inserts nothing", async () => {
    const result = await createDocument("event-1", { name: "Waiver", document_type: "waiver" });

    expect(result).toEqual({ success: false, error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminDocuments).not.toHaveBeenCalled();
  });

  it("re-authorizes the rendered event for a write (default access)", async () => {
    await createDocument("event-1", { name: "Waiver", document_type: "waiver" });

    // Exactly (actor, token, operation): no options object, so access defaults to "write".
    expect(resolveRenderedEventScope).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resolveRenderedEventScope).mock.calls[0]).toHaveLength(3);
    expect(vi.mocked(resolveRenderedEventScope).mock.calls[0]?.slice(1)).toEqual(["event-1", "manage"]);
  });
});

describe("document file_path ownership (PORTAL-02)", () => {
  const OTHER_ORG = "99999999-9999-4999-8999-999999999999";

  it.each([
    `${OTHER_ORG}/documents/a.pdf`,
    "org-1/../11111111-1111-4111-8111-111111111111/a.pdf",
    "org-1\\..\\a.pdf",
    "/org-1/a.pdf",
  ])("createDocument refuses %s and writes nothing", async (filePath) => {
    mockProfileFindFirst.mockResolvedValue(undefined);
    const result = await createDocument("event-1", { name: "x", document_type: "resource", file_path: filePath });
    expect(result).toMatchObject({ success: false });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("createDocument accepts a key under the camp's own profile prefix", async () => {
    const result = await createDocument("event-1", {
      name: "x",
      document_type: "resource",
      file_path: "11111111-1111-4111-8111-111111111111/documents/1-a.pdf",
    });
    expect(result).toMatchObject({ success: true });
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("getDocumentDownloadUrl refuses a path outside the camp without signing", async () => {
    mockProfileFindFirst.mockResolvedValue(undefined);
    mockFindFirst.mockResolvedValue({ id: "doc-1" });
    const result = await getDocumentDownloadUrl(`${OTHER_ORG}/documents/a.pdf`);
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
    expect(result).toEqual({ error: "Document not found" });
  });

  it("deleteDocument never deletes a stored object outside the camp", async () => {
    mockProfileFindFirst.mockResolvedValue(undefined);
    mockFindFirst.mockResolvedValueOnce({ filePath: `${OTHER_ORG}/documents/a.pdf` });
    const result = await deleteDocument("doc-1");
    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, data: undefined });
  });
});
