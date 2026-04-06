import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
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

// Mock storage
const mockUploadFile = vi.fn();
const mockGetSignedDownloadUrl = vi.fn();
vi.mock("@/lib/storage/client", () => ({
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  getSignedDownloadUrl: (...args: unknown[]) => mockGetSignedDownloadUrl(...args),
}));

// Mock Supabase server client
const mockRpc = vi.fn().mockResolvedValue({ data: null, error: null });
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(() => ({
    rpc: mockRpc,
  })),
}));

// Drizzle mock helpers
const mockSignaturesFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      documentSignatures: {
        findFirst: (...args: unknown[]) => mockSignaturesFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          returning: (...returnArgs: unknown[]) => mockInsertReturning(...returnArgs),
        };
      },
    }),
  },
}));

import { invalidate } from "@/lib/cache";

import { getDocumentDownloadUrl, signDocument } from "./actions";

// ---------------------------------------------------------------------------
// signDocument
// ---------------------------------------------------------------------------
describe("signDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: insert returns a row with an ID
    mockInsertReturning.mockResolvedValue([{ id: "sig-abc" }]);
  });

  it("signs document successfully (no signature data)", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);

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
    // No signature data — no upload and no queue enqueue
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns error when already signed", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce({ id: "sig-1" });

    const result = await signDocument("doc-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Already signed");
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    mockInsertReturning.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
    expect(invalidate.memberDocuments).not.toHaveBeenCalled();
  });

  it("extracts first IP from x-forwarded-for header with multiple values", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);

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
    mockSignaturesFindFirst.mockResolvedValueOnce(null);

    mockHeadersGet.mockReturnValue(null);

    await signDocument("doc-1");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: "unknown",
      }),
    );
  });

  it("uploads signature PNG and enqueues PDF generation when signatureData is provided", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    mockUploadFile.mockResolvedValueOnce(undefined);
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", {
      dataUrl: "data:image/png;base64,abc123",
      type: "drawn",
      signerName: "Test User",
    });

    expect(result.success).toBe(true);

    // Signature PNG uploaded to storage
    expect(mockUploadFile).toHaveBeenCalledWith(
      "documents",
      "org-1/signatures/user-123/doc-1.png",
      expect.any(Buffer),
      "image/png",
    );

    // Row inserted without signedPdfPath
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        userId: "user-123",
        orgId: "org-1",
      }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(expect.not.objectContaining({ signedPdfPath: expect.anything() }));

    // Queue message enqueued with correct payload
    expect(mockRpc).toHaveBeenCalledWith("pgmq_send", {
      queue_name: "playaos_document_signing_queue",
      message: expect.objectContaining({
        signatureId: "sig-abc",
        documentId: "doc-1",
        profileId: "user-123",
        orgId: "org-1",
        signatureImagePath: "org-1/signatures/user-123/doc-1.png",
        signerName: "Test User",
      }),
    });
  });

  it("does not enqueue when no signatureData provided", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    mockHeadersGet.mockReturnValue(null);

    await signDocument("doc-1");

    expect(mockRpc).not.toHaveBeenCalled();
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
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://storage.example.com/documents/file.pdf?token=abc");

    const result = await getDocumentDownloadUrl("path/to/file.pdf");

    expect(result).toEqual({
      url: "https://storage.example.com/documents/file.pdf?token=abc",
    });
  });

  it("returns error when storage fails", async () => {
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("File not found"));

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result).toEqual({ error: "File not found" });
  });
});
