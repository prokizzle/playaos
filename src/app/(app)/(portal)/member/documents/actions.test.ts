import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    SIGNING_REQUEST_CREATED: "Signing Request Created",
    DOCUMENT_SIGNED: "Document Signed",
  },
  track: vi.fn(),
  identifyFromDb: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberDocuments: vi.fn(),
  },
}));

// Mock Documenso actions
const mockCreateSigningRequest = vi.fn();
const mockGetTemplateRecipientId = vi.fn();

vi.mock("@/lib/documenso/actions", () => ({
  createSigningRequest: (...args: unknown[]) => mockCreateSigningRequest(...args),
  getTemplateRecipientId: (...args: unknown[]) => mockGetTemplateRecipientId(...args),
}));

// Mock next/headers
const mockHeadersGet = vi.fn();
vi.mock("next/headers", () => ({
  headers: vi.fn(() =>
    Promise.resolve({
      get: mockHeadersGet,
    }),
  ),
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    clerkUserId: "clerk-user-123",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "user@test.com",
  }),
}));

// Mock R2 storage
const mockGetPresignedDownloadUrl = vi.fn();
vi.mock("@/lib/storage/client", () => ({
  getPresignedDownloadUrl: (...args: unknown[]) => mockGetPresignedDownloadUrl(...args),
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      documents: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      documentSignatures: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return Promise.resolve();
      },
    }),
  },
}));

import { invalidate } from "@/lib/cache";

import { createSigningRequestForDocument, getDocumentDownloadUrl, signDocument } from "./actions";

// ---------------------------------------------------------------------------
// signDocument
// ---------------------------------------------------------------------------
describe("signDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs document successfully", async () => {
    // No existing signature
    mockFindFirst.mockResolvedValueOnce(null);
    mockInsertValues.mockResolvedValue(undefined);

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "192.168.1.1";
      return null;
    });

    const result = await signDocument("doc-1");

    expect(result.success).toBe(true);
    expect(invalidate.memberDocuments).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        userId: "user-123",
        ipAddress: "192.168.1.1",
      }),
    );
  });

  it("returns error when already signed", async () => {
    // Existing signature found
    mockFindFirst.mockResolvedValueOnce({ id: "sig-1" });

    const result = await signDocument("doc-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Already signed");
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("extracts first IP from x-forwarded-for header with multiple values", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockInsertValues.mockResolvedValue(undefined);

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "10.0.0.1,192.168.1.1,172.16.0.1";
      return null;
    });

    await signDocument("doc-1");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: "10.0.0.1",
      }),
    );
  });

  it("uses 'unknown' when x-forwarded-for header is missing", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockInsertValues.mockResolvedValue(undefined);

    mockHeadersGet.mockReturnValue(null);

    await signDocument("doc-1");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: "unknown",
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// createSigningRequestForDocument
// ---------------------------------------------------------------------------
describe("createSigningRequestForDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates signing request successfully", async () => {
    // Document lookup
    mockFindFirst
      .mockResolvedValueOnce({
        id: "doc-1",
        documensoTemplateId: "tmpl-42",
        orgId: "org-1",
      })
      // Profile lookup
      .mockResolvedValueOnce({ email: "jane@test.com", name: "Jane Doe" });

    mockGetTemplateRecipientId.mockResolvedValue(99);
    mockCreateSigningRequest.mockResolvedValue({
      token: "sign-token-abc",
      documensoDocumentId: 1001,
      host: "https://documenso.example.com",
    });

    const result = await createSigningRequestForDocument("doc-1");

    expect(result).toEqual({
      token: "sign-token-abc",
      documensoDocumentId: 1001,
      host: "https://documenso.example.com",
    });
    expect(mockGetTemplateRecipientId).toHaveBeenCalledWith("tmpl-42");
    expect(mockCreateSigningRequest).toHaveBeenCalledWith("tmpl-42", 99, "jane@test.com", "Jane Doe");
  });

  it("throws error when document not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow("Document not found");
  });

  it("throws error when document has no Documenso template", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "doc-1",
      documensoTemplateId: null,
    });

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow(
      "Document does not have a Documenso template",
    );
  });

  it("throws error when profile not found", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "doc-1", documensoTemplateId: "tmpl-42" }).mockResolvedValueOnce(null);

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow("Profile not found");
  });

  it("uses email as name when profile name is null", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "doc-1", documensoTemplateId: "tmpl-42" })
      .mockResolvedValueOnce({ email: "jane@test.com", name: null });

    mockGetTemplateRecipientId.mockResolvedValue(99);
    mockCreateSigningRequest.mockResolvedValue({
      token: "t",
      documensoDocumentId: 1,
      host: "h",
    });

    await createSigningRequestForDocument("doc-1");

    expect(mockCreateSigningRequest).toHaveBeenCalledWith("tmpl-42", 99, "jane@test.com", "jane@test.com");
  });
});

// ---------------------------------------------------------------------------
// getDocumentDownloadUrl
// ---------------------------------------------------------------------------
describe("getDocumentDownloadUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns signed URL successfully", async () => {
    mockGetPresignedDownloadUrl.mockResolvedValueOnce("https://storage.example.com/documents/file.pdf?token=abc");

    const result = await getDocumentDownloadUrl("path/to/file.pdf");

    expect(result).toEqual({
      url: "https://storage.example.com/documents/file.pdf?token=abc",
    });
  });

  it("returns error when storage fails", async () => {
    mockGetPresignedDownloadUrl.mockRejectedValueOnce(new Error("File not found"));

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result).toEqual({ error: "File not found" });
  });
});
