import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@/lib/documents/contract-html", () => ({
  hasHtmlContent: (doc: { html_content?: string | null }) => !!doc.html_content?.trim(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET } = await import("@/app/api/member/documents/route");

const makeRequest = (): NextRequest =>
  new Request("http://localhost/api/member/documents", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;

interface MockDocumentSignature {
  id: string;
  signed_at: string;
  user_id: string;
}

interface MockDocument {
  id: string;
  name: string;
  description: string;
  document_type: string;
  file_path: string | null;
  external_url: string | null;
  deadline: string;
  year: number;
  is_active: boolean;
  html_content: string | null;
  document_signatures: MockDocumentSignature[];
}

const mockDocSigned: MockDocument = {
  id: "doc-1",
  name: "Camp Agreement",
  description: "Annual camp agreement",
  document_type: "required",
  file_path: null,
  external_url: null,
  deadline: "2024-06-01",
  year: new Date().getFullYear(),
  is_active: true,
  html_content: "<p>Contract content</p>",
  document_signatures: [{ id: "sig-1", signed_at: "2024-01-15T12:00:00Z", user_id: "user-1" }],
};

const mockDocUnsigned: MockDocument = {
  id: "doc-2",
  name: "Safety Agreement",
  description: "Safety rules",
  document_type: "required",
  file_path: "docs/safety.pdf",
  external_url: null,
  deadline: "2024-06-01",
  year: new Date().getFullYear(),
  is_active: true,
  html_content: null,
  document_signatures: [],
};

interface MockContractSection {
  document_id: string;
  title: string;
  body_html: string;
  sort_order: number;
}

interface MakeFromMockOptions {
  documents?: MockDocument[] | null;
  docsError?: Record<string, unknown> | null;
  sections?: MockContractSection[] | null;
}

const makeFromMock = ({
  documents = [mockDocSigned],
  docsError = null,
  sections = [],
}: MakeFromMockOptions = {}): ReturnType<typeof vi.fn> => {
  return vi.fn((table: string) => {
    if (table === "documents") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: () => ({
                order: () => ({ data: documents, error: docsError }),
              }),
            }),
          }),
        }),
      };
    }
    if (table === "contract_sections") {
      return {
        select: () => ({
          in: () => ({
            order: () => ({ data: sections, error: null }),
          }),
        }),
      };
    }
    return {};
  });
};

const mockAuth = (fromFn: ReturnType<typeof makeFromMock> = makeFromMock()): void => {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: fromFn } as any,
    error: null,
  });
};

describe("GET /api/member/documents", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns signed document with status 'signed'", async () => {
    mockAuth();
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.documents).toHaveLength(1);
    expect(body.documents[0].status).toBe("signed");
    expect(body.documents[0].title).toBe("Camp Agreement");
    expect(body.documents[0].type).toBe("agreement");
    expect(body.documents[0].htmlContent).toBe("<p>Contract content</p>");
    expect(body.unsignedCount).toBe(0);
  });

  it("returns unsigned required doc and increments unsignedCount", async () => {
    mockAuth(makeFromMock({ documents: [mockDocUnsigned] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].status).toBe("pending");
    expect(body.unsignedCount).toBe(1);
  });

  it("fetches contract_sections when doc has no html_content (line 51 true branch)", async () => {
    mockAuth(
      makeFromMock({
        documents: [mockDocUnsigned],
        sections: [{ document_id: "doc-2", title: "Safety Rules", body_html: "<p>Be safe</p>", sort_order: 1 }],
      }),
    );
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].htmlContent).toContain("Safety Rules");
    expect(body.documents[0].htmlContent).toContain("Be safe");
  });

  it("uses externalUrl for url field when present (line 90 || branch true)", async () => {
    const docWithExternal = {
      ...mockDocUnsigned,
      id: "doc-3",
      external_url: "https://example.com/doc",
      file_path: null,
    };
    mockAuth(makeFromMock({ documents: [docWithExternal] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].url).toBe("https://example.com/doc");
    expect(body.documents[0].externalUrl).toBe("https://example.com/doc");
  });

  it("uses filePath for url when no externalUrl (line 90 || second branch)", async () => {
    mockAuth(makeFromMock({ documents: [mockDocUnsigned] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].url).toBe("docs/safety.pdf");
    expect(body.documents[0].filePath).toBe("docs/safety.pdf");
  });

  it("returns null url when neither externalUrl nor filePath (line 90 || null fallback)", async () => {
    const docNoUrl = { ...mockDocUnsigned, id: "doc-4", file_path: null, external_url: null };
    mockAuth(makeFromMock({ documents: [docNoUrl] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].url).toBeNull();
  });

  it("returns reference type for non-required documents (line 85 ternary false)", async () => {
    const refDoc = { ...mockDocSigned, id: "doc-5", document_type: "reference" };
    mockAuth(makeFromMock({ documents: [refDoc] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents[0].type).toBe("reference");
    expect(body.unsignedCount).toBe(0); // non-required, not counted
  });

  it("returns empty documents list when none found (line 70 || branch)", async () => {
    mockAuth(makeFromMock({ documents: [] }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents).toEqual([]);
    expect(body.unsignedCount).toBe(0);
  });

  it("covers || [] fallback when documents is null (line 48)", async () => {
    mockAuth(makeFromMock({ documents: null }));
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.documents).toEqual([]);
    expect(body.unsignedCount).toBe(0);
  });

  it("covers sections ?? [] fallback when contract_sections returns null (line 58)", async () => {
    mockAuth(makeFromMock({ documents: [mockDocUnsigned], sections: null }));
    const res = await GET(makeRequest());
    const body = await res.json();
    // sections is null → ?? [] → no sections added → htmlContent is null
    expect(body.documents[0].htmlContent).toBeNull();
  });

  it("returns 500 when docsError is set (line 43-44 throw)", async () => {
    mockAuth(makeFromMock({ docsError: { message: "query failed" } }));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch documents" });
  });

  it("returns 500 when an unexpected error is thrown (catch block)", async () => {
    const throwingFrom = vi.fn().mockImplementation(() => {
      throw new Error("Unexpected DB failure");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: throwingFrom } as any,
      error: null,
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });
});
