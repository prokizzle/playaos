import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");

// --- Mocks ---

const mockServiceFrom = vi.fn();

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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom }),
}));

vi.mock("@/lib/documenso/actions", () => ({
  getTemplateRecipientId: vi.fn(),
  createSigningRequest: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { getTemplateRecipientId, createSigningRequest } = await import("@/lib/documenso/actions");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/documents/signing-url", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const DOC_ID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

describe("POST /api/member/documents/signing-url", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(401);
  });

  it("returns 400 if documentId is missing", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 400 if documentId is not a UUID", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const res = await POST(makeRequest({ documentId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 404 if document not found", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(404);
  });

  it("returns 400 if document has no Documenso template", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { id: DOC_ID, name: "Waiver", documenso_template_id: null, is_active: true },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("e-signature");
  });

  it("returns signingUrl on success", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    let callCount = 0;
    mockServiceFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: () => {
            callCount++;
            if (callCount === 1) {
              return {
                data: { id: DOC_ID, name: "Waiver", documenso_template_id: "tmpl-1", is_active: true },
                error: null,
              };
            }
            // Second call: profile lookup
            return {
              data: { email: "member@waffles.local", name: "Test Member" },
              error: null,
            };
          },
        }),
      }),
    }));

    vi.mocked(getTemplateRecipientId).mockResolvedValue(42);
    vi.mocked(createSigningRequest).mockResolvedValue({
      token: "sign-token-abc",
      documensoDocumentId: 123,
      host: "https://documenso.example.com",
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(200);

    const body = await res.json();
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.example.com";
    expect(body.signingUrl).toBe(
      `${baseUrl}/embed/sign?token=sign-token-abc&host=${encodeURIComponent("https://documenso.example.com")}`,
    );
  });

  it("returns 500 with error message when Documenso fails", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    let callCount = 0;
    mockServiceFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: () => {
            callCount++;
            if (callCount === 1) {
              return {
                data: { id: DOC_ID, name: "Waiver", documenso_template_id: "tmpl-1", is_active: true },
                error: null,
              };
            }
            return {
              data: { email: "member@waffles.local", name: "Test Member" },
              error: null,
            };
          },
        }),
      }),
    }));

    vi.mocked(getTemplateRecipientId).mockRejectedValue(new Error("Template has no recipients configured"));

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error).toBe("Template has no recipients configured");
  });
});
