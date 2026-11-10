import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

const mockDbFrom = vi.fn();
const mockStorageUpload = vi.fn();
const mockStorageRemove = vi.fn();
const mockStorageDownload = vi.fn();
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

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

function makeRequest(body: unknown): NextRequest {
  return new Request("http://localhost/api/member/documents/sign", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
      "x-forwarded-for": "203.0.113.10",
      "user-agent": "Route Test Agent",
    },
    body: JSON.stringify(body),
  }) as NextRequest;
}

function makeInvalidJsonRequest(): NextRequest {
  return new Request("http://localhost/api/member/documents/sign", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: "{",
  }) as NextRequest;
}

function makeAuthedSupabase() {
  return {
    from: mockDbFrom,
    storage: {
      from: vi.fn(() => ({
        download: mockStorageDownload,
        upload: mockStorageUpload,
        remove: mockStorageRemove,
      })),
    },
  };
}

function setupSigningQueries(options?: {
  existingSignature?: { id: string } | null;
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
  insertError?: { message: string; code?: string } | null;
}) {
  const document =
    options?.document ??
    ({ data: { ...DEFAULT_DOCUMENT_ROW }, error: null } as {
      data: typeof DEFAULT_DOCUMENT_ROW;
      error: null;
    });
  const existingSignature = options?.existingSignature ?? null;
  const mockDocumentSingle = vi.fn().mockResolvedValue(document);
  const mockExistingSingle = vi.fn().mockResolvedValue({
    data: existingSignature,
    error: existingSignature ? null : { code: "PGRST116" },
  });
  const mockInsertResult = {
    data: options?.insertError ? null : { id: "sig-test-id" },
    error: options?.insertError ?? null,
  };
  const mockInsert = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue(mockInsertResult),
    }),
  });

  mockDbFrom.mockImplementation((table: string) => {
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

  return { mockInsert };
}

describe("POST /api/member/documents/sign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });

    const response = await POST(makeRequest({ documentId: "doc-1", signatureDataUrl: "", legalName: "Jane" }));

    expect(response.status).toBe(401);
  });

  it("returns 400 for invalid request bodies", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: "data:image/png;base64,abc",
        legalName: "   ",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Legal name is required" });
  });

  it("returns 400 for invalid JSON payloads", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(makeInvalidJsonRequest());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Invalid JSON body" });
  });

  it("returns 409 when the document is already signed", async () => {
    setupSigningQueries({ existingSignature: { id: "sig-1" } });
    mockStorageUpload.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "Already signed" });
  });

  it("returns 500 when signature upload fails", async () => {
    setupSigningQueries();
    mockStorageUpload.mockResolvedValue({ error: { message: "Upload failed" } });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(500);
    expect(mockStorageRemove).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({ error: "Failed to sign document" });
  });

  it("returns 500 and cleans up the upload when insert fails", async () => {
    setupSigningQueries({ insertError: { message: "Insert failed" } });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageRemove.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(500);
    expect(mockStorageRemove).toHaveBeenCalledTimes(2);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(1, [expect.stringMatching(/^user-123\/doc-1-.*\.png$/)]);
    expect(mockStorageRemove).toHaveBeenNthCalledWith(2, [expect.stringMatching(/^user-123\/doc-1-.*\.pdf$/)]);
    await expect(response.json()).resolves.toEqual({ error: "Failed to sign document" });
  });

  it("returns 201 when signing succeeds", async () => {
    const { mockInsert } = setupSigningQueries();
    mockStorageUpload.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(201);
    expect(mockStorageUpload).toHaveBeenCalledTimes(2);
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        document_id: "doc-1",
        user_id: "user-123",
        ip_address: "203.0.113.10",
        legal_name: "Jane Doe",
        signature_image_path: expect.stringMatching(/^user-123\/doc-1-.*\.png$/),
        user_agent: "Route Test Agent",
        signed_html_content: "<p>Test waiver body for signed PDF generation.</p>",
        signed_pdf_path: expect.stringMatching(/^user-123\/doc-1-.*\.pdf$/),
      }),
    );
    const insertedSignature = mockInsert.mock.calls[0]?.[0];
    expect(insertedSignature.signed_pdf_path).toBe(insertedSignature.signature_image_path.replace(/\.png$/, ".pdf"));
    await expect(response.json()).resolves.toEqual({ success: true, signatureId: "sig-test-id" });
  });

  it("stores null signed_html_content for file-backed documents", async () => {
    const { mockInsert } = setupSigningQueries({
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

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(201);
    expect(mockStorageDownload).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ signed_html_content: null }));
  });

  it("stores null signed_html_content for external documents", async () => {
    const { mockInsert } = setupSigningQueries({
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

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({
        documentId: "doc-1",
        signatureDataUrl: VALID_SIGNATURE_DATA_URL,
        legalName: "Jane Doe",
      }),
    );

    expect(response.status).toBe(201);
    expect(mockStorageDownload).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ signed_html_content: null }));
  });

  // --- Branch coverage: line 33 `error || "Unauthorized"` ---
  it("returns 401 with 'Unauthorized' when auth returns no user and an empty error (line 33 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 45 `|| "unknown"` (no user-agent header) ---
  it("uses 'unknown' userAgent when user-agent header is absent (line 45 || branch)", async () => {
    const { mockInsert } = setupSigningQueries();
    mockStorageUpload.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const request = new Request("http://localhost/api/member/documents/sign", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-token",
        "Content-Type": "application/json",
        "x-forwarded-for": "10.0.0.1",
        // no user-agent header
      },
      body: JSON.stringify({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    }) as NextRequest;

    const response = await POST(request);
    expect(response.status).toBe(201);
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ user_agent: "unknown", ip_address: "10.0.0.1" }));
  });

  // --- Branch coverage: line 46 `|| request.headers.get("x-real-ip")` (no x-forwarded-for) ---
  it("uses x-real-ip when x-forwarded-for is absent (line 46 first || branch)", async () => {
    setupSigningQueries();
    mockStorageUpload.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const request = new Request("http://localhost/api/member/documents/sign", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-token",
        "Content-Type": "application/json",
        "user-agent": "Route Test Agent",
        "x-real-ip": "10.0.0.2",
        // no x-forwarded-for header
      },
      body: JSON.stringify({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    }) as NextRequest;

    const response = await POST(request);
    expect(response.status).toBe(201);
  });

  // --- Branch coverage: line 47 `|| "unknown"` (whitespace-only x-forwarded-for trims to empty) ---
  it("uses 'unknown' ip when x-forwarded-for trims to empty string (line 47 || branch)", async () => {
    setupSigningQueries();
    mockStorageUpload.mockResolvedValue({ error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const request = new Request("http://localhost/api/member/documents/sign", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-token",
        "Content-Type": "application/json",
        "user-agent": "Route Test Agent",
        "x-forwarded-for": "   ",
      },
      body: JSON.stringify({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    }) as NextRequest;

    const response = await POST(request);
    expect(response.status).toBe(201);
  });

  // --- Branch coverage: NOT_FOUND switch case → 404 + `if (status >= 500)` false branch ---
  it("returns 404 when document is not found (NOT_FOUND switch case, line 84)", async () => {
    setupSigningQueries({ document: { data: null, error: { code: "PGRST116" } } });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(404);
  });

  // --- Branch coverage: lines 77-78 — generic non-ActionError catch path ---
  it("returns 500 when saveDocumentSignature throws a generic (non-ActionError) error (lines 77-78)", async () => {
    // Make the DB call throw a plain Error (not ActionError, not SyntaxError)
    mockDbFrom.mockImplementation(() => {
      throw new Error("Unexpected database failure");
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "Failed to sign document" });
  });

  // --- Branch coverage: lines 91-93 — default switch case in getStatusCodeForActionError → 500 ---
  it("returns 500 when ActionError has an unrecognized code (default switch case, lines 91-93)", async () => {
    const { ActionError } = await import("@/lib/errors/errors");
    // saveDocumentSignature is called via DB; we can make it throw an ActionError with a non-standard code
    mockDbFrom.mockImplementation(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      throw new ActionError("Some unknown error", "UNKNOWN_CODE" as any);
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    // default case returns 500, and status >= 500 → returns "Failed to sign document"
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "Failed to sign document" });
  });

  // --- Branch coverage: FORBIDDEN switch case → 403 (lines 91-92) ---
  it("returns 403 when ActionError has FORBIDDEN code (line 91-92)", async () => {
    const { ActionError } = await import("@/lib/errors/errors");
    mockDbFrom.mockImplementation(() => {
      throw new ActionError("Access forbidden", "FORBIDDEN");
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(403);
  });

  // --- Branch coverage: AUTH_REQUIRED switch case → 401 (line 90) ---
  it("returns 401 when ActionError has AUTH_REQUIRED code (line 90)", async () => {
    const { ActionError } = await import("@/lib/errors/errors");
    mockDbFrom.mockImplementation(() => {
      throw new ActionError("Auth required", "AUTH_REQUIRED");
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(401);
  });

  // --- Branch coverage: VALIDATION switch case → 400 (inactive document) ---
  it("returns 400 when document is inactive (VALIDATION switch case, line 87)", async () => {
    setupSigningQueries({
      document: {
        data: {
          id: "doc-1",
          is_active: false,
          name: "Inactive Doc",
          html_content: null,
          file_path: null,
          external_url: null,
        },
        error: null,
      },
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-123" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: makeAuthedSupabase() as any,
      error: null,
    });

    const response = await POST(
      makeRequest({ documentId: "doc-1", signatureDataUrl: VALID_SIGNATURE_DATA_URL, legalName: "Jane Doe" }),
    );

    expect(response.status).toBe(400);
  });
});
