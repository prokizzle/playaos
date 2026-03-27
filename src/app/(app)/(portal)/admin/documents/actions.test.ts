import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/clerk", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

const mockDeleteFile = vi.fn();
const mockGetSignedDownloadUrl = vi.fn();
vi.mock("@/lib/storage/client", () => ({
  deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
  getSignedDownloadUrl: (...args: unknown[]) => mockGetSignedDownloadUrl(...args),
}));

const mockFindFirst = vi.fn();
const mockDeleteWhere = vi.fn();
const mockInsertValues = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      documents: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({ values: mockInsertValues }),
    delete: () => ({ where: mockDeleteWhere }),
    update: () => ({ set: () => ({ where: vi.fn() }) }),
  },
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminDocuments: vi.fn(),
    memberDocuments: vi.fn(),
  },
}));

vi.mock("@/lib/documenso/actions", () => ({
  createDocumensoTemplate: vi.fn(),
  deleteDocumensoTemplate: vi.fn(),
}));

import { deleteDocument, getDocumentDownloadUrl } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockDeleteWhere.mockResolvedValue([]);
  mockInsertValues.mockResolvedValue([]);
});

describe("getDocumentDownloadUrl", () => {
  it("calls getSignedDownloadUrl with bucket 'documents' and filePath, returns { url }", async () => {
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://example.supabase.co/signed/doc.pdf");

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(mockGetSignedDownloadUrl).toHaveBeenCalledWith("documents", "user-1/doc.pdf");
    expect(result).toEqual({ url: "https://example.supabase.co/signed/doc.pdf" });
  });

  it("returns { error } when storage throws", async () => {
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("Bucket access denied"));

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(result).toEqual({ error: "Bucket access denied" });
  });

  it("returns generic error message when non-Error is thrown", async () => {
    mockGetSignedDownloadUrl.mockRejectedValueOnce("some string error");

    const result = await getDocumentDownloadUrl("user-1/doc.pdf");

    expect(result).toEqual({ error: "Failed to generate download URL" });
  });
});

describe("deleteDocument", () => {
  it("calls deleteFile with bucket 'documents' and filePath when doc has filePath", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: "user-1/doc.pdf", documensoTemplateId: null });
    mockDeleteFile.mockResolvedValueOnce(undefined);

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).toHaveBeenCalledWith("documents", "user-1/doc.pdf");
    expect(result).toEqual({ success: true });
  });

  it("skips deleteFile when doc has no filePath", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: null, documensoTemplateId: null });

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("continues DB cleanup even if deleteFile throws", async () => {
    mockFindFirst.mockResolvedValueOnce({ filePath: "user-1/doc.pdf", documensoTemplateId: null });
    mockDeleteFile.mockRejectedValueOnce(new Error("Storage error"));

    const result = await deleteDocument("doc-1");

    // DB cleanup should still proceed and succeed
    expect(result).toEqual({ success: true });
    // delete was still called for signatures, reminders, and the document itself
    expect(mockDeleteWhere).toHaveBeenCalledTimes(3);
  });

  it("continues when doc is not found in DB", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await deleteDocument("doc-1");

    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });
});
