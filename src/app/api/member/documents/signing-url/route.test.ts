import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");

// --- Mocks ---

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

vi.mock("@/lib/documenso/actions", () => ({
  getTemplateRecipientId: vi.fn(),
  createSigningRequest: vi.fn(),
}));

const mockFindFirstDocument = vi.fn();
const mockFindFirstProfile = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      documents: { findFirst: (...args: unknown[]) => mockFindFirstDocument(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
  },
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

function mockMemberAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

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
    mockMemberAuth();

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 400 if documentId is not a UUID", async () => {
    mockMemberAuth();

    const res = await POST(makeRequest({ documentId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 404 if document not found", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue(null);

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(404);
  });

  it("returns 400 if document is not active", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: false,
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("no longer active");
  });

  it("returns 400 if document has no Documenso template", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: null,
      isActive: true,
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("e-signature");
  });

  it("returns 404 if profile has no email", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: true,
    });
    mockFindFirstProfile.mockResolvedValue({ email: null, name: "Test Member" });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Profile not found");
  });

  it("uses email as name fallback when profile has no name", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: true,
    });
    mockFindFirstProfile.mockResolvedValue({
      email: "member@waffles.local",
      name: null,
    });

    vi.mocked(getTemplateRecipientId).mockResolvedValue(42);
    vi.mocked(createSigningRequest).mockResolvedValue({
      token: "sign-token-abc",
      documensoDocumentId: 123,
      host: "https://documenso.example.com",
    });

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(200);
    // Verify createSigningRequest was called with email as name fallback
    expect(vi.mocked(createSigningRequest)).toHaveBeenCalledWith(
      "tmpl-1",
      42,
      "member@waffles.local",
      "member@waffles.local",
    );
  });

  it("returns 500 with fallback message when non-Error is thrown", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: true,
    });
    mockFindFirstProfile.mockResolvedValue({
      email: "member@waffles.local",
      name: "Test Member",
    });

    vi.mocked(getTemplateRecipientId).mockRejectedValue("non-error object");

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to generate signing URL");
  });

  it("returns signingUrl on success", async () => {
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: true,
    });
    mockFindFirstProfile.mockResolvedValue({
      email: "member@waffles.local",
      name: "Test Member",
    });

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
    mockMemberAuth();
    mockFindFirstDocument.mockResolvedValue({
      id: DOC_ID,
      name: "Waiver",
      documensoTemplateId: "tmpl-1",
      isActive: true,
    });
    mockFindFirstProfile.mockResolvedValue({
      email: "member@waffles.local",
      name: "Test Member",
    });

    vi.mocked(getTemplateRecipientId).mockRejectedValue(new Error("Template has no recipients configured"));

    const res = await POST(makeRequest({ documentId: DOC_ID }));
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.error).toBe("Template has no recipients configured");
  });
});
