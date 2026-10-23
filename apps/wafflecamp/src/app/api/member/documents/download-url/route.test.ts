import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS } from "@/lib/documents/document-signed-url";

const mockFrom = vi.fn();
const mockCreateSignedUrl = vi.fn();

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
const { logError } = await import("@/lib/errors/logger");
const { POST } = await import("./route");

const makeRequest = (body: unknown): NextRequest =>
  new Request("http://localhost/api/member/documents/download-url", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }) as NextRequest;

const makeInvalidJsonRequest = (): NextRequest =>
  new Request("http://localhost/api/member/documents/download-url", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: "{not-json",
  }) as NextRequest;

const makeAuthedSupabase = () => ({
  from: mockFrom,
  storage: {
    from: vi.fn(() => ({
      createSignedUrl: mockCreateSignedUrl,
    })),
  },
});

function mockDocumentsTableMaybeSingle(result: { data: unknown; error: unknown }) {
  const mockMaybeSingle = vi.fn().mockResolvedValue(result);
  mockFrom.mockImplementation((table: string) => {
    if (table === "documents") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(() => ({
                  maybeSingle: mockMaybeSingle,
                })),
              })),
            })),
          })),
        })),
      };
    }
    return {};
  });
  return mockMaybeSingle;
}

describe("POST /api/member/documents/download-url", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await POST(makeRequest({ filePath: "waivers/x.pdf" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when filePath is missing", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("filePath is required");
  });

  it("returns 400 when body is not valid JSON", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeInvalidJsonRequest());
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Invalid JSON");
  });

  it("returns 400 for path traversal or absolute paths", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    for (const filePath of ["../secret.pdf", "/etc/passwd", "\\Windows\\file.pdf"]) {
      const res = await POST(makeRequest({ filePath }));
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error: string };
      expect(json.error).toBe("Invalid file path");
    }
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockCreateSignedUrl).not.toHaveBeenCalled();
  });

  it("returns 404 when no active document matches filePath for the current year", async () => {
    mockDocumentsTableMaybeSingle({ data: null, error: null });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "unknown/key.pdf" }));
    expect(res.status).toBe(404);
    expect(mockCreateSignedUrl).not.toHaveBeenCalled();
  });

  it("returns 500 when document lookup returns an error", async () => {
    mockDocumentsTableMaybeSingle({ data: null, error: { message: "db error" } });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "waivers/ok.pdf" }));
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Failed to generate download URL");
    expect(vi.mocked(logError)).toHaveBeenCalled();
    expect(mockCreateSignedUrl).not.toHaveBeenCalled();
  });

  it("returns 200 with signed URL when document exists and storage succeeds", async () => {
    mockDocumentsTableMaybeSingle({
      data: { id: "doc-1" },
      error: null,
    });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://signed.example/test" },
      error: null,
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "waivers/ok.pdf" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { url: string };
    expect(json.url).toBe("https://signed.example/test");
    expect(mockCreateSignedUrl).toHaveBeenCalledWith("waivers/ok.pdf", DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS);
  });

  it("returns 500 when storage createSignedUrl fails", async () => {
    mockDocumentsTableMaybeSingle({
      data: { id: "doc-1" },
      error: null,
    });
    mockCreateSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "Object not found" },
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "waivers/ok.pdf" }));
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Failed to generate download URL");
  });

  it("returns 500 when getSignedUrlForActiveDocumentFile throws (catch block lines 70-71)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected DB failure");
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "waivers/ok.pdf" }));
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Failed to generate download URL");
    expect(vi.mocked(logError)).toHaveBeenCalled();
  });

  it("returns 500 when storage returns no error but signedUrl is missing (line 44 ?? branch)", async () => {
    mockDocumentsTableMaybeSingle({
      data: { id: "doc-1" },
      error: null,
    });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: null },
      error: null,
    });

    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" },
      supabase: makeAuthedSupabase(),
      error: null,
    });

    const res = await POST(makeRequest({ filePath: "waivers/ok.pdf" }));
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Failed to generate download URL");
  });
});
