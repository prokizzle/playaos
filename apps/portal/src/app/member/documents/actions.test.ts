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

// Rendered scope: the bound token is re-authorized by resolveRenderedEventScope (ADR-129).
const SCOPE_TOKEN = "annual:2026";
const mockResolveRenderedEventScope = vi.fn();
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: (...args: unknown[]) => mockResolveRenderedEventScope(...args),
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { allowEvent: "published" } }));

// Drizzle mock helpers
const mockApplicationsFindFirst = vi.fn();
// resolveSigningTarget's participation lookup when there is no application (playa-0i3qp.11.106).
const mockParticipationLimit = vi.fn();
const mockSignaturesFindFirst = vi.fn();
const mockDocumentsFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();
const mockLockSigner = vi.fn();
// lockSigningTarget re-checks the resolved target under lock and holds its event FOR SHARE.
const mockLockSigningTarget = vi.fn();

vi.mock("@playa-os/portal-data/documents/signing-lock", () => ({
  lockSigner: (...args: unknown[]) => mockLockSigner(...args),
  lockSigningTarget: (...args: unknown[]) => mockLockSigningTarget(...args),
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
      applications: {
        findFirst: (...args: unknown[]) => mockApplicationsFindFirst(...args),
      },
      documentSignatures: {
        findFirst: (...args: unknown[]) => mockSignaturesFindFirst(...args),
      },
      documents: {
        findFirst: (...args: unknown[]) => mockDocumentsFindFirst(...args),
      },
    },
    select: () => ({
      from: () => ({ where: () => ({ limit: (...args: unknown[]) => mockParticipationLimit(...args) }) }),
    }),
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
import { ConflictError, EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getDocumentDownloadUrl, signDocument } from "./actions";

// ---------------------------------------------------------------------------
// signDocument
// ---------------------------------------------------------------------------
describe("signDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockParticipationLimit.mockReset().mockResolvedValue([]);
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
    mockLockSigner.mockReset().mockResolvedValue(undefined);
    mockLockSigningTarget.mockReset().mockResolvedValue(undefined);
    mockApplicationsFindFirst.mockReset().mockResolvedValue(undefined);
    mockResolveRenderedEventScope.mockReset().mockResolvedValue({ kind: "annual", year: 2026 });
  });

  it("checks the document's event inside the signing transaction", async () => {
    mockDocumentsFindFirst.mockResolvedValue({ id: "doc-1", orgId: "org-1", source: "uploaded", eventId: "event-a" });
    await signDocument(SCOPE_TOKEN, "doc-1");
    expect(mockLockSigner).toHaveBeenCalledWith(expect.anything(), "org-1", "user-123");
    expect(mockLockSigningTarget).toHaveBeenCalledWith(expect.anything(), "org-1", "user-123", {
      kind: "event_document",
      eventId: "event-a",
    });
    // Signer first, then the target, as the member and contract signing flows lock.
    expect(mockLockSigner.mock.invocationCallOrder[0]).toBeLessThan(
      mockLockSigningTarget.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("refuses an archived event's document with EVENT_READ_ONLY and records no signature", async () => {
    mockDocumentsFindFirst.mockResolvedValue({ id: "doc-1", orgId: "org-1", source: "uploaded", eventId: "event-a" });
    mockLockSigningTarget.mockRejectedValue(new EventReadOnlyError("event-a"));

    const result = await signDocument(SCOPE_TOKEN, "doc-1");

    expect(result).toMatchObject({ success: false, code: "EVENT_READ_ONLY" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("signs document successfully (no signature data)", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);

    mockHeadersGet.mockImplementation((name: string) => {
      if (name === "x-forwarded-for") return "192.168.1.1";
      return null;
    });

    const result = await signDocument(SCOPE_TOKEN, "doc-1");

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

    const result = await signDocument(SCOPE_TOKEN, "doc-1");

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

    const result = await signDocument(SCOPE_TOKEN, "doc-1");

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

    await signDocument(SCOPE_TOKEN, "doc-1");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: "10.0.0.1",
      }),
    );
  });

  it("uses 'unknown' when x-forwarded-for header is missing", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);

    mockHeadersGet.mockReturnValue(null);

    await signDocument(SCOPE_TOKEN, "doc-1");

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

    const result = await signDocument(SCOPE_TOKEN, "doc-1", {
      dataUrl: "data:image/png;base64,abc123",
      type: "drawn",
      signerName: "Test User",
    });

    expect(result.success).toBe(true);

    // Signature PNG uploaded to the bucket buildSignedPdf reads from.
    // One key per signing attempt, so a re-sign never overwrites an earlier signature's image.
    const imagePath = mockUploadFile.mock.calls[0]?.[1] as string;
    expect(imagePath).toMatch(/^org-1\/signatures\/user-123\/doc-1\/[0-9a-f-]{36}\.png$/);
    expect(mockUploadFile).toHaveBeenCalledWith("signature-images", imagePath, expect.any(Buffer), "image/png");

    // Row inserted with the image path so downstream readers can trace the original signature.
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        userId: "user-123",
        orgId: "org-1",
        signatureImagePath: imagePath,
      }),
    );

    expect(mockRpc).not.toHaveBeenCalled();
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        signature: expect.objectContaining({
          id: "sig-abc",
          signerName: "Test User",
          signatureType: "drawn",
          signatureImagePath: imagePath,
        }),
      }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith({ signedPdfPath: "org-1/doc-1/sig-abc.pdf" });
  });

  it("keeps the signature when buildSignedPdf fails", async () => {
    mockSignaturesFindFirst.mockResolvedValueOnce(null);
    vi.mocked(buildSignedPdf).mockRejectedValueOnce(new Error("PDF failed"));
    mockHeadersGet.mockReturnValue(null);

    const result = await signDocument(SCOPE_TOKEN, "doc-1");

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
    const result = await signDocument(SCOPE_TOKEN, "doc-1", {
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
    await signDocument(SCOPE_TOKEN, "doc-1");
    const { sql, params } = new PgDialect().sqlToQuery(mockDocumentsFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."published_at" is not null');
    expect(sql).toContain('"documents"."is_active"');
    expect(params).toEqual(expect.arrayContaining(["org-1", "doc-1", true]));
  });
});

// ---------------------------------------------------------------------------
// signDocument — rendered scope and event signatures (playa-0i3qp.11.49)
// ---------------------------------------------------------------------------
describe("signDocument in the rendered scope (playa-0i3qp.11.49)", () => {
  type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];
  const EVENT_A = { kind: "event", year: 2026, event: { id: "event-a" } };
  const LEGACY_DOC = { id: "doc-1", orgId: "org-1", source: "uploaded", filePath: "w.pdf", eventId: null, year: 2026 };
  const existingWhere = () => new PgDialect().sqlToQuery(mockSignaturesFindFirst.mock.calls[0]?.[0]?.where as SqlArg);

  beforeEach(() => {
    vi.clearAllMocks();
    mockParticipationLimit.mockReset().mockResolvedValue([]);
    mockSignaturesFindFirst.mockReset().mockResolvedValue(null);
    mockDocumentsFindFirst.mockReset().mockResolvedValue(LEGACY_DOC);
    mockInsertReturning.mockReset().mockResolvedValue([{ id: "sig-a", signedAt: "2026-07-01T00:00:00.000Z" }]);
    vi.mocked(buildSignedPdf).mockReset().mockResolvedValue({ pdfPath: "org-1/doc-1/sig-a.pdf" });
    mockLockSigner.mockReset().mockResolvedValue(undefined);
    mockLockSigningTarget.mockReset().mockResolvedValue(undefined);
    mockApplicationsFindFirst.mockReset().mockResolvedValue(undefined);
    mockResolveRenderedEventScope.mockReset().mockResolvedValue(EVENT_A);
  });

  it("re-authorizes the bound token as a member read of the rendered event", async () => {
    mockApplicationsFindFirst.mockResolvedValue({ id: "app-a" });

    await signDocument("event-a", "doc-1");

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "user-123", role: "member" }),
      "event-a",
      "read_member_event",
      { allowEvent: "published", access: "write" },
    );
  });

  it("refuses a stale scope token and records nothing", async () => {
    mockResolveRenderedEventScope.mockRejectedValue(new ForbiddenError("Event scope is no longer current"));

    const result = await signDocument("annual:2025", "doc-1");

    expect(result).toMatchObject({ success: false, error: "This page is out of date. Reload it and sign again." });
    expect(mockDocumentsFindFirst).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("signs a legacy event-less document for event A through the member's application to A", async () => {
    mockApplicationsFindFirst.mockResolvedValue({ id: "app-a" });

    const result = await signDocument("event-a", "doc-1");

    expect(result.success).toBe(true);
    // A legacy event-less signature does not make this a duplicate: only one for event A does.
    const { sql, params } = existingWhere();
    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(params).toContain("event-a");
    // The application gives the signature event A (sync_document_signature_event_id).
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: "doc-1", applicationId: "app-a" }),
    );
    // The signature writes to event A: the application is re-checked and A held in the transaction.
    expect(mockLockSigningTarget).toHaveBeenCalledWith(expect.anything(), "org-1", "user-123", {
      kind: "event_application",
      eventId: "event-a",
      applicationId: "app-a",
    });
  });

  it("refuses when the participation is cancelled between target resolution and the insert", async () => {
    // Resolved as a member-visible participation (no application), then cancelled during the upload:
    // the locked re-check refuses it, so no signature is written (#2488 review).
    mockParticipationLimit.mockResolvedValue([{ id: "ep-a" }]);
    mockLockSigningTarget.mockRejectedValue(
      new ConflictError("Your participation changed while the document was being signed. Try again."),
    );

    const result = await signDocument("event-a", "doc-1", {
      dataUrl: "data:image/png;base64,AAAA",
      type: "drawn",
      signerName: "Pat",
    });

    expect(result).toMatchObject({ success: false });
    expect(mockLockSigningTarget).toHaveBeenCalledWith(expect.anything(), "org-1", "user-123", {
      kind: "event_participation",
      eventId: "event-a",
      participationId: "ep-a",
    });
    expect(mockUploadFile).toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("gives each signing attempt its own image key", async () => {
    mockApplicationsFindFirst.mockResolvedValue({ id: "app-a" });
    const drawn = { dataUrl: "data:image/png;base64,iVBORw0KGgo=", type: "drawn" as const, signerName: "Member" };

    await signDocument("event-a", "doc-1", drawn);
    await signDocument("event-a", "doc-1", drawn);

    const [first, second] = mockUploadFile.mock.calls.map((call) => call[1]);
    expect(first).not.toBe(second);
  });

  it("treats an embed signature on the member's application to A as already signed", async () => {
    mockApplicationsFindFirst.mockResolvedValue({ id: "app-a" });
    // The embed row has the application and no user; the duplicate check must still find it.
    mockSignaturesFindFirst.mockResolvedValue({ id: "embed-sig" });

    const result = await signDocument("event-a", "doc-1");

    expect(result).toMatchObject({ success: false, error: "Already signed" });
    const { sql, params } = existingWhere();
    expect(sql).toContain('"document_signatures"."application_id" = $');
    expect(params).toContain("app-a");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses a re-sign already recorded for event A", async () => {
    mockApplicationsFindFirst.mockResolvedValue({ id: "app-a" });
    mockSignaturesFindFirst.mockResolvedValue({ id: "sig-a" });

    const result = await signDocument("event-a", "doc-1");

    expect(result).toMatchObject({ success: false });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses a legacy document on event A when the member has no application to A, before any upload", async () => {
    const result = await signDocument("event-a", "doc-1", {
      dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      type: "drawn",
      signerName: "Member",
    });

    expect(result).toMatchObject({ success: false, error: "Your camp needs to publish a waiver for this event" });
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("signs event A's own document with no application lookup or event predicate", async () => {
    mockDocumentsFindFirst.mockResolvedValue({ ...LEGACY_DOC, eventId: "event-a" });

    const result = await signDocument("event-a", "doc-1");

    expect(result.success).toBe(true);
    expect(mockApplicationsFindFirst).not.toHaveBeenCalled();
    expect(existingWhere().sql).not.toContain("event_id");
    expect(mockInsertValues).toHaveBeenCalledWith(expect.not.objectContaining({ applicationId: expect.anything() }));
  });
});

// ---------------------------------------------------------------------------
// getDocumentDownloadUrl
// ---------------------------------------------------------------------------
describe("getDocumentDownloadUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockParticipationLimit.mockReset().mockResolvedValue([]);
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

  it("refuses a file the member's participation does not cover, before signing any URL (playa-0i3qp.11.2.68)", async () => {
    vi.mocked(sourceDocumentDownloadUrl).mockRejectedValueOnce(new Error("Document not found"));

    expect(await getDocumentDownloadUrl("past-event.pdf")).toEqual({ error: "Document not found" });
    expect(mockGetSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns error when storage fails", async () => {
    mockGetSignedDownloadUrl.mockRejectedValueOnce(new Error("File not found"));

    const result = await getDocumentDownloadUrl("nonexistent.pdf");

    expect(result).toEqual({ error: "File not found" });
  });
});
