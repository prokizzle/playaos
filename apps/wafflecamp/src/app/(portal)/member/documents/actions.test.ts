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

// Mock requireAuth
const mockRequireAuth = vi.fn().mockResolvedValue({ id: "user-123" });
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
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
const mockStorageFrom = vi.fn();
const mockStorageCreateSignedUrl = vi.fn();
const mockStorageUpload = vi.fn();
const mockStorageRemove = vi.fn();
const mockStorageDownload = vi.fn();
/** 1×1 PNG — valid for pdf-lib embedPng (builds flattened signed PDF) */
const VALID_SIGNATURE_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const DEFAULT_DOCUMENT_ROW = {
  id: "doc-1",
  is_active: true,
  name: "Test Document",
  html_content: "<p>Test waiver body for signed PDF generation.</p>" as string | null,
  file_path: null as string | null,
  external_url: null as string | null,
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockAuthFrom,
      storage: {
        from: mockStorageFrom.mockImplementation(() => ({
          createSignedUrl: mockStorageCreateSignedUrl,
          download: mockStorageDownload,
          upload: mockStorageUpload,
          remove: mockStorageRemove,
        })),
      },
    }),
  ),
}));

import { invalidate } from "@/lib/cache";
import type { TablesInsert } from "@/types/database";

import { getDocumentAttachmentUrl, getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "./actions";

function setupSigningMocks(options?: {
  document?: {
    data: {
      id: string;
      is_active: boolean;
      name?: string;
      html_content?: string | null;
      file_path?: string | null;
      external_url?: string | null;
    } | null;
    error: { code: string } | null;
  };
  existingSignature?: { id: string } | null;
  insertError?: { message: string; code?: string } | null;
}) {
  const document =
    options?.document ??
    ({ data: { ...DEFAULT_DOCUMENT_ROW }, error: null } as {
      data: typeof DEFAULT_DOCUMENT_ROW;
      error: null;
    });
  const existingSignature = options?.existingSignature ?? null;
  const insertError = options?.insertError ?? null;

  const mockDocumentSingle = vi.fn().mockResolvedValue(document);
  const mockExistingSingle = vi.fn().mockResolvedValue({
    data: existingSignature,
    error: existingSignature ? null : { code: "PGRST116" },
  });
  const mockInsertSingle = vi.fn().mockResolvedValue({
    data: insertError ? null : { id: "sig-new-1" },
    error: insertError,
  });
  const mockInsertSelect = vi.fn(() => ({ single: mockInsertSingle }));
  const mockInsert = vi.fn((_row: TablesInsert<"document_signatures">) => ({ select: mockInsertSelect }));

  mockAuthFrom.mockImplementation((table: string) => {
    if (table === "documents") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockDocumentSingle,
          })),
        })),
      };
    }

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

  return { mockDocumentSingle, mockExistingSingle, mockInsert };
}

// ---------------------------------------------------------------------------
// signDocument
// ---------------------------------------------------------------------------
describe("signDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs document with signature image successfully", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const { mockInsert } = setupSigningMocks();

    // Storage upload succeeds
    mockStorageUpload.mockResolvedValue({ error: null });

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "192.168.1.1";
      if (name === "user-agent") return "Mozilla/5.0";
      return null;
    });

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane Doe");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.signatureId).toBe("sig-new-1");
    expect(mockStorageFrom.mock.calls).toEqual([["signatures"], ["signatures"]]);
    expect(mockStorageUpload).toHaveBeenCalledTimes(2);
    expect(mockStorageUpload).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("user-123/doc-1-"),
      expect.any(Buffer),
      expect.objectContaining({ contentType: "image/png", upsert: false }),
    );
    expect(mockStorageUpload).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("user-123/doc-1-"),
      expect.any(Buffer),
      expect.objectContaining({ contentType: "application/pdf", upsert: false }),
    );
    expect(invalidate.memberDocuments).toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        document_id: "doc-1",
        user_id: "user-123",
        ip_address: "192.168.1.1",
        legal_name: "Jane Doe",
        user_agent: "Mozilla/5.0",
        signature_image_path: expect.stringContaining("user-123/doc-1-"),
        signed_html_content: "<p>Test waiver body for signed PDF generation.</p>",
        signed_pdf_path: expect.stringContaining("user-123/doc-1-"),
      }),
    );

    const insertedSignature = mockInsert.mock.calls[0]?.[0];
    if (!insertedSignature) throw new Error("expected a document_signatures insert");
    expect(insertedSignature.signed_pdf_path).toBe(insertedSignature.signature_image_path?.replace(/\.png$/, ".pdf"));
  });

  it("stores null signed_html_content for file-backed documents", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const { mockInsert } = setupSigningMocks({
      document: {
        data: {
          ...DEFAULT_DOCUMENT_ROW,
          html_content: null,
          file_path: "documents/test-waiver.docx",
        },
        error: null,
      },
    });

    mockStorageUpload.mockResolvedValue({ error: null });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane Doe");

    expect(result.success).toBe(true);
    expect(mockStorageDownload).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ signed_html_content: null }));
  });

  it("stores null signed_html_content for external documents", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    const { mockInsert } = setupSigningMocks({
      document: {
        data: {
          ...DEFAULT_DOCUMENT_ROW,
          html_content: null,
          external_url: "https://example.com/test-waiver.pdf",
        },
        error: null,
      },
    });

    mockStorageUpload.mockResolvedValue({ error: null });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane Doe");

    expect(result.success).toBe(true);
    expect(mockStorageDownload).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ signed_html_content: null }));
  });

  it("returns error when already signed", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks({ existingSignature: { id: "sig-1" } });

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Already signed");
  });

  it("returns error when not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("returns error when signature upload fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks();

    mockStorageUpload.mockResolvedValue({ error: { message: "Upload failed" } });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to upload signature");
  });

  it("cleans up the signature image when signed PDF upload fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks();

    mockStorageUpload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({
      error: { message: "PDF upload failed" },
    });
    mockStorageRemove.mockResolvedValue({ error: null });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to store signed PDF");
    expect(mockStorageRemove).toHaveBeenCalledTimes(1);
    expect(mockStorageRemove).toHaveBeenCalledWith([expect.stringMatching(/^user-123\/doc-1-.*\.png$/)]);
  });

  it("returns error when insert fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks({ insertError: { message: "Insert failed" } });

    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageRemove.mockResolvedValue({ error: null });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
    expect(mockStorageRemove).toHaveBeenCalledTimes(2);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(1, [expect.stringMatching(/^user-123\/doc-1-.*\.png$/)]);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(2, [expect.stringMatching(/^user-123\/doc-1-.*\.pdf$/)]);
  });

  it("returns conflict when insert hits the unique signature constraint", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks({
      insertError: { message: "duplicate key value violates unique constraint", code: "23505" },
    });

    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageRemove.mockResolvedValue({ error: null });
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Already signed");
    expect(mockStorageRemove).toHaveBeenCalledTimes(2);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(1, [expect.stringMatching(/^user-123\/doc-1-.*\.png$/)]);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(2, [expect.stringMatching(/^user-123\/doc-1-.*\.pdf$/)]);
  });

  it("returns error when document is inactive", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
    setupSigningMocks({
      document: {
        data: { ...DEFAULT_DOCUMENT_ROW, is_active: false },
        error: null,
      },
    });

    const result = await signDocument("doc-1", VALID_SIGNATURE_DATA_URL, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Document is no longer active");
  });

  it("returns error when signature payload is too large", async () => {
    const largeSignature = `data:image/png;base64,${"A".repeat(700_000)}`;

    const result = await signDocument("doc-1", largeSignature, "Jane");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Signature image too large");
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

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://storage.example.com/documents/file.pdf?token=abc");
  });

  it("returns error when storage fails", async () => {
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "File not found" },
    });

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File not found");
  });
});

// ---------------------------------------------------------------------------
// getDocumentAttachmentUrl
// ---------------------------------------------------------------------------
describe("getDocumentAttachmentUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requests a forced-download signed URL (download: true)", async () => {
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://storage.example.com/documents/file.pdf?download" },
      error: null,
    });

    const result = await getDocumentAttachmentUrl("path/to/file.pdf");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://storage.example.com/documents/file.pdf?download");
    expect(mockStorageCreateSignedUrl).toHaveBeenCalledWith("path/to/file.pdf", expect.any(Number), { download: true });
  });

  it("returns error when storage fails", async () => {
    mockStorageCreateSignedUrl.mockResolvedValue({ data: null, error: { message: "File not found" } });

    const result = await getDocumentAttachmentUrl("nonexistent.pdf");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File not found");
  });
});

// ---------------------------------------------------------------------------
// getSignedCopyUrl
// ---------------------------------------------------------------------------
describe("getSignedCopyUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-123" });
  });

  it("returns error when not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));
    const result = await getSignedCopyUrl("550e8400-e29b-41d4-a716-446655440000");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("returns validation error for malformed signature IDs", async () => {
    const result = await getSignedCopyUrl("not-a-uuid");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid signature ID");
  });

  it("returns not found when signature row does not exist", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    mockAuthFrom.mockImplementation((table: string) => {
      if (table === "document_signatures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await getSignedCopyUrl("550e8400-e29b-41d4-a716-446655440000");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Signature not found");
  });

  it("returns forbidden when signature belongs to another user", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { signed_pdf_path: "signed/doc-1.pdf", signature_image_path: null, user_id: "other-user" },
      error: null,
    });
    mockAuthFrom.mockImplementation((table: string) => {
      if (table === "document_signatures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle,
            })),
          })),
        };
      }
      return {};
    });

    const result = await getSignedCopyUrl("550e8400-e29b-41d4-a716-446655440000");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Access denied");
  });

  it("uses documents bucket when signed_pdf_path is present", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { signed_pdf_path: "signed/doc-1.pdf", signature_image_path: "user-123/sig.png", user_id: "user-123" },
      error: null,
    });
    mockAuthFrom.mockImplementation((table: string) => {
      if (table === "document_signatures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle,
            })),
          })),
        };
      }
      return {};
    });
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://storage.example.com/documents/signed/doc-1.pdf" },
      error: null,
    });

    const result = await getSignedCopyUrl("550e8400-e29b-41d4-a716-446655440000");
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toContain("/documents/signed/doc-1.pdf");
    expect(mockStorageFrom).toHaveBeenCalledWith("documents");
  });

  it("falls back to signatures bucket when only signature_image_path exists", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { signed_pdf_path: null, signature_image_path: "user-123/sig.png", user_id: "user-123" },
      error: null,
    });
    mockAuthFrom.mockImplementation((table: string) => {
      if (table === "document_signatures") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle,
            })),
          })),
        };
      }
      return {};
    });
    mockStorageCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://storage.example.com/signatures/user-123/sig.png" },
      error: null,
    });

    const result = await getSignedCopyUrl("550e8400-e29b-41d4-a716-446655440000");
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toContain("/signatures/user-123/sig.png");
    expect(mockStorageFrom).toHaveBeenCalledWith("signatures");
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { buildDocumentsDomain } = await import("@/lib/playaos/domains/documents");
    const user = await requireAuth();
    return {
      member: { id: user.id },
      domains: {
        documents: buildDocumentsDomain(() => {
          throw new Error("Unexpected API call");
        }, "legacy"),
      },
    };
  },
}));
