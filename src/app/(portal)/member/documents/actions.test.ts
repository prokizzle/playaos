import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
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

// Supabase mock
const mockGetUser = vi.fn();
const mockAuthFrom = vi.fn();
const mockServiceFrom = vi.fn();
const mockStorageCreateSignedUrl = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockAuthFrom,
      storage: {
        from: vi.fn(() => ({
          createSignedUrl: mockStorageCreateSignedUrl,
        })),
      },
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockServiceFrom,
  })),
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
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    // No existing signature
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    // Insert signature
    const mockInsert = vi.fn().mockResolvedValue({
      error: null,
    });

    mockAuthFrom.mockImplementation((table: string) => {
      if (table === "document_signatures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: mockExistingSingle,
              })),
            })),
          })),
          insert: mockInsert,
        };
      }
      return {};
    });

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "192.168.1.1";
      return null;
    });

    const result = await signDocument("doc-1");

    expect(result).toEqual({ success: true });
    expect(invalidate.memberDocuments).toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith({
      document_id: "doc-1",
      user_id: "user-123",
      ip_address: "192.168.1.1",
    });
  });

  it("returns error when already signed", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: { id: "sig-1" },
      error: null,
    });

    mockAuthFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockExistingSingle,
          })),
        })),
      })),
    });

    const result = await signDocument("doc-1");

    expect(result).toEqual({ error: "Already signed" });
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await signDocument("doc-1");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when insert fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsert = vi.fn().mockResolvedValue({
      error: { message: "Insert failed" },
    });

    mockAuthFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockExistingSingle,
          })),
        })),
      })),
      insert: mockInsert,
    });

    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1");

    expect(result).toEqual({ error: "Insert failed" });
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("extracts first IP from x-forwarded-for header with multiple values", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsert = vi.fn().mockResolvedValue({
      error: null,
    });

    mockAuthFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockExistingSingle,
          })),
        })),
      })),
      insert: mockInsert,
    });

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "10.0.0.1,192.168.1.1,172.16.0.1";
      return null;
    });

    await signDocument("doc-1");

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        ip_address: "10.0.0.1",
      }),
    );
  });

  it("uses 'unknown' when x-forwarded-for header is missing", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const mockExistingSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST116" },
    });
    const mockInsert = vi.fn().mockResolvedValue({
      error: null,
    });

    mockAuthFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockExistingSingle,
          })),
        })),
      })),
      insert: mockInsert,
    });

    mockHeadersGet.mockReturnValue(null);

    await signDocument("doc-1");

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        ip_address: "unknown",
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
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });

    // Document lookup via service client
    const mockDocSingle = vi.fn().mockResolvedValue({
      data: {
        id: "doc-1",
        documenso_template_id: "tmpl-42",
      },
      error: null,
    });
    // Profile lookup via service client
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { email: "jane@test.com", name: "Jane Doe" },
      error: null,
    });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "documents") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockDocSingle,
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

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

  it("throws error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow("Not authenticated");
  });

  it("throws error when document not found", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });

    const mockDocSingle = vi.fn().mockResolvedValue({
      data: null,
      error: null,
    });

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockDocSingle,
        })),
      })),
    });

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow("Document not found");
  });

  it("throws error when document has no Documenso template", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });

    const mockDocSingle = vi.fn().mockResolvedValue({
      data: {
        id: "doc-1",
        documenso_template_id: null,
      },
      error: null,
    });

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockDocSingle,
        })),
      })),
    });

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow(
      "Document does not have a Documenso template",
    );
  });

  it("throws error when profile not found", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });

    const mockDocSingle = vi.fn().mockResolvedValue({
      data: {
        id: "doc-1",
        documenso_template_id: "tmpl-42",
      },
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: null,
      error: null,
    });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "documents") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockDocSingle,
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    await expect(createSigningRequestForDocument("doc-1")).rejects.toThrow("Profile not found");
  });

  it("uses email as name when profile name is null", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });

    const mockDocSingle = vi.fn().mockResolvedValue({
      data: {
        id: "doc-1",
        documenso_template_id: "tmpl-42",
      },
      error: null,
    });
    const mockProfileSingle = vi.fn().mockResolvedValue({
      data: { email: "jane@test.com", name: null },
      error: null,
    });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "documents") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockDocSingle,
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSingle,
            })),
          })),
        };
      }
      return {};
    });

    mockGetTemplateRecipientId.mockResolvedValue(99);
    mockCreateSigningRequest.mockResolvedValue({
      token: "t",
      documensoDocumentId: 1,
      host: "h",
    });

    await createSigningRequestForDocument("doc-1");

    // When name is null, email should be used as the signer name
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
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: {
        signedUrl: "https://storage.example.com/documents/file.pdf?token=abc",
      },
      error: null,
    });

    const result = await getDocumentDownloadUrl("path/to/file.pdf");

    expect(result).toEqual({
      url: "https://storage.example.com/documents/file.pdf?token=abc",
    });
  });

  it("returns error when storage fails", async () => {
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "File not found" },
    });

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result).toEqual({ error: "File not found" });
  });
});
