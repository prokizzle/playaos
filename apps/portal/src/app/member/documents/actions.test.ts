import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    DOCUMENT_SIGNED: "Document Signed",
  },
  track: vi.fn(),
  identifyFromDb: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberDocuments: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-data/documents/signed-pdf", () => ({
  buildSignedPdf: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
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

// Mock portal auth
vi.mock("@playa-os/portal-auth/context", () => ({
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
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  getSignedDownloadUrl: (...args: unknown[]) => mockGetSignedDownloadUrl(...args),
}));

vi.mock("@playa-os/portal-data/documents/admin", () => ({
  sourceDocumentDownloadUrl: vi.fn(async ({ filePath }: { filePath: string }) => ({
    url: await mockGetSignedDownloadUrl("documents", filePath),
  })),
}));

// Mock Supabase server client
const mockRpc = vi.fn().mockResolvedValue({ data: null, error: null });
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(() => ({
    rpc: mockRpc,
  })),
}));

// Drizzle mock helpers
const mockSignaturesFindFirst = vi.fn();
const mockDocumentsFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();
const mockAssertEventWritable = vi.fn();

vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => mockAssertEventWritable(...args),
}));

const mockInsert = () => ({
  values: (...args: unknown[]) => {
    mockInsertValues(...args);
    return {
      returning: (...returnArgs: unknown[]) => mockInsertReturning(...returnArgs),
    };
  },
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documentSignatures: {
        findFirst: (...args: unknown[]) => mockSignaturesFindFirst(...args),
      },
      documents: {
        findFirst: (...args: unknown[]) => mockDocumentsFindFirst(...args),
      },
    },
    insert: () => mockInsert(),
    transaction: (run: (tx: unknown) => unknown) => run({ insert: () => mockInsert() }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return {
          where: (...whereArgs: unknown[]) => mockUpdateWhere(...whereArgs),
        };
      },
    }),
  },
}));

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { sourceDocumentDownloadUrl } from "@playa-os/portal-data/documents/admin";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getDocumentDownloadUrl, signDocument } from "./actions";

// ---------------------------------------------------------------------------
// signDocument
// ---------------------------------------------------------------------------
describe("signDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignaturesFindFirst.mockReset().mockResolvedValue(null);
    mockDocumentsFindFirst.mockReset();
    mockInsertReturning.mockReset();
    vi.mocked(buildSignedPdf).mockReset();
    // Default: insert returns a row with an ID
    mockInsertReturning.mockResolvedValue([{ id: "sig-abc", signedAt: "2026-05-20T00:00:00.000Z" }]);
    mockDocumentsFindFirst.mockResolvedValue({
      id: "doc-1",
      orgId: "org-1",
      source: "generated",
      filePath: null,
      content: { title: "Waiver", sections: [{ id: "s1", heading: "Rules", body: "Be cool", required: true }] },
    });
    vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "org-1/doc-1/sig-abc.pdf" });
    mockAssertEventWritable.mockReset().mockResolvedValue(undefined);
  });

  it("checks the document's event inside the signing transaction", async () => {
    mockDocumentsFindFirst.mockResolvedValue({ id: "doc-1", orgId: "org-1", source: "uploaded", eventId: "event-a" });
    await signDocument("doc-1");
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
  });

  it("refuses an archived event's document with EVENT_READ_ONLY and records no signature", async () => {
    mockDocumentsFindFirst.mockResolvedValue({ id: "doc-1", orgId: "org-1", source: "uploaded", eventId: "event-a" });
    mockAssertEventWritable.mockRejectedValue(new EventReadOnlyError("event-a"));

    const result = await signDocument("doc-1");

    expect(result).toMatchObject({ success: false, code: "EVENT_READ_ONLY" });
    expect(mockInsertValues).not.toHaveBeenCalled();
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
    // No signature data — no image upload or queue enqueue, but checkbox PDF is still generated.
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        document: expect.objectContaining({ id: "doc-1", orgId: "org-1", source: "generated" }),
        signature: expect.objectContaining({
          id: "sig-abc",
          signerName: "user@test.com",
          signedAt: "2026-05-20T00:00:00.000Z",
          ipAddress: "192.168.1.1",
          signatureType: "checkbox",
        }),
      }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith({ signedPdfPath: "org-1/doc-1/sig-abc.pdf" });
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
    if (!result.success) expect(result.error).toBe("Something went wrong. Please try again.");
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

  it("uploads signature PNG and stores signed_pdf_path when signatureData is provided", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    mockUploadFile.mockResolvedValueOnce(undefined);
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1", {
      dataUrl: "data:image/png;base64,abc123",
      type: "drawn",
      signerName: "Test User",
    });

    expect(result.success).toBe(true);

    // Signature PNG uploaded to the bucket buildSignedPdf reads from.
    expect(mockUploadFile).toHaveBeenCalledWith(
      "signature-images",
      "org-1/signatures/user-123/doc-1.png",
      expect.any(Buffer),
      "image/png",
    );

    // Row inserted with the image path so downstream readers can trace the original signature.
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        userId: "user-123",
        orgId: "org-1",
        signatureImagePath: "org-1/signatures/user-123/doc-1.png",
      }),
    );

    expect(mockRpc).not.toHaveBeenCalled();
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        signature: expect.objectContaining({
          id: "sig-abc",
          signerName: "Test User",
          signatureType: "drawn",
          signatureImagePath: "org-1/signatures/user-123/doc-1.png",
        }),
      }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith({ signedPdfPath: "org-1/doc-1/sig-abc.pdf" });
  });

  it("keeps the signature when buildSignedPdf fails", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    vi.mocked(buildSignedPdf).mockRejectedValueOnce(new Error("PDF failed"));
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument("doc-1");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "signDocument/buildSignedPdf",
        extra: expect.objectContaining({ signatureId: "sig-abc" }),
      }),
    );
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("refuses an unavailable document before creating signatures or uploading files", async () => {
    mockDocumentsFindFirst.mockResolvedValueOnce(null);
    const result = await signDocument("doc-1", {
      dataUrl: "data:image/png;base64,abc123",
      type: "drawn",
      signerName: "Test User",
    });
    expect(result.success).toBe(false);
    expect(mockSignaturesFindFirst).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(buildSignedPdf).not.toHaveBeenCalled();
  });

  it("selects only published active documents in the acting camp before signing", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    await signDocument("doc-1");
    const { sql, params } = new PgDialect().sqlToQuery(mockDocumentsFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(sql).toContain('"documents"."is_active"');
    expect(params).toEqual(expect.arrayContaining(["org-1", "doc-1", true]));
  });
});

// ---------------------------------------------------------------------------
// getDocumentDownloadUrl
// ---------------------------------------------------------------------------
describe("getDocumentDownloadUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires camp authentication before obtaining a document download", async () => {
    vi.mocked(requireOrgContext).mockRejectedValueOnce(new Error("Authentication required"));
    expect(await getDocumentDownloadUrl("path/to/file.pdf")).toEqual({ error: "Authentication required" });
    expect(sourceDocumentDownloadUrl).not.toHaveBeenCalled();
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns signed URL successfully", async () => {
    mockGetSignedDownloadUrl.mockResolvedValueOnce("https://storage.example.com/documents/file.pdf?token=abc");

    const result = await getDocumentDownloadUrl("path/to/file.pdf");

    expect(result).toEqual({ url: "https://storage.example.com/documents/file.pdf?token=abc" });
    expect(sourceDocumentDownloadUrl).toHaveBeenCalledWith({
      orgId: "org-1",
      filePath: "path/to/file.pdf",
      admin: false,
      profileId: "user-123",
    });
  });

  it("returns error when storage fails", async () => {
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("File not found"));

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result).toEqual({ error: "File not found" });
  });
});
