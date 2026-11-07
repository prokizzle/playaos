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

vi.mock("@/lib/request-event-context", () => ({
  resolveRenderedAdminEvent: vi.fn().mockResolvedValue({ id: "event-1", startDate: "2030-08-01" }),
}));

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
const mockDeleteWhere = vi.fn();
const mockInsertValues = vi.fn();
const mockUpdateSet = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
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

import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

import { createDocument, deleteDocument, getDocumentDownloadUrl, toggleDocumentActive } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockDeleteWhere.mockResolvedValue([]);
  mockInsertValues.mockResolvedValue([]);
});

describe("getDocumentDownloadUrl", () => {
  it("requires admin context before signing a URL", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://example.supabase.co/signed/doc.pdf");

    await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("does not call storage when requireAdminContext rejects", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));

    await expect(getDocumentDownloadUrl("user-1/doc.pdf")).rejects.toThrow("Forbidden");
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("calls getSignedDownloadUrl with bucket 'documents' and filePath, returns { url }", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://example.supabase.co/signed/doc.pdf");

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(mockGetSignedDownloadUrl).toHaveBeenCalledWith("documents", "user-1/doc.pdf");
    expect(result).toEqual({ url: "https://example.supabase.co/signed/doc.pdf" });
  });

  it("returns error string when storage throws", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("Bucket access denied"));

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(result).toEqual({ error: "Bucket access denied" });
  });

  it("returns generic error message when non-Error is thrown", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1" });
    mockGetSignedDownloadUrl.mockRejectedValueOnce("some string error");

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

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
    mockFindFirst.mockResolvedValueOnce({ filePath: "user-1/doc.pdf" });
    mockDeleteFile.mockResolvedValueOnce(undefined);

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).toHaveBeenCalledWith("documents", "user-1/doc.pdf");
    expect(result).toEqual({ success: true, data: undefined });
  });

  it("skips deleteFile when doc has no filePath", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: null });

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, data: undefined });
  });

  it("continues DB cleanup even if deleteFile throws", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: "user-1/doc.pdf" });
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
      expect.objectContaining({ eventId: "event-1", year: 2030, isActive: true, publishedAt: expect.any(String) }),
    );
    expect(resolveRenderedAdminEvent).toHaveBeenCalledWith(expect.anything(), "event-1", "manage");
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
  const RENDERED_EVENT = { id: "event-1", startDate: "2030-08-01" };

  beforeEach(() => {
    // The rendered event was archived after the page rendered: the resolver refuses the write.
    vi.mocked(resolveRenderedAdminEvent).mockReset();
    vi.mocked(resolveRenderedAdminEvent).mockRejectedValue(new EventReadOnlyError());
  });

  afterEach(() => {
    vi.mocked(resolveRenderedAdminEvent).mockReset();
    vi.mocked(resolveRenderedAdminEvent).mockResolvedValue(RENDERED_EVENT as never);
  });

  it("refuses with EVENT_READ_ONLY and inserts nothing", async () => {
    const result = await createDocument("event-1", { name: "Waiver", document_type: "waiver" });

    expect(result).toEqual({ success: false, error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminDocuments).not.toHaveBeenCalled();
  });

  it("re-authorizes the rendered event for a write (default access)", async () => {
    await createDocument("event-1", { name: "Waiver", document_type: "waiver" });

    // Exactly (actor, renderedEventId, operation): no options object, so access defaults to "write".
    expect(resolveRenderedAdminEvent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resolveRenderedAdminEvent).mock.calls[0]).toHaveLength(3);
    expect(vi.mocked(resolveRenderedAdminEvent).mock.calls[0]?.slice(1)).toEqual(["event-1", "manage"]);
  });
});
