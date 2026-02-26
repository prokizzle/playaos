import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockUpload = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockRemove = vi.fn();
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
  createServiceClient: () => ({
    from: mockServiceFrom,
    storage: {
      from: () => ({
        upload: mockUpload,
        getPublicUrl: mockGetPublicUrl,
        remove: mockRemove,
      }),
    },
  }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST, DELETE } = await import("./route");

function makeUploadRequest(file?: File): NextRequest {
  const formData = new FormData();
  if (file) {
    formData.append("photo", file);
  }
  return new Request("http://localhost/api/member/profile/photo", {
    method: "POST",
    headers: { Authorization: "Bearer test-token" },
    body: formData,
  }) as unknown as NextRequest;
}

function makeDeleteRequest(): NextRequest {
  return new Request("http://localhost/api/member/profile/photo", {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function createTestFile(name: string, type: string, sizeBytes: number): File {
  const buffer = new ArrayBuffer(sizeBytes);
  return new File([buffer], name, { type });
}

describe("POST /api/member/profile/photo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });

    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(401);
  });

  it("returns 400 if no file provided", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("No file provided");
  });

  it("returns 400 for invalid file type", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const file = createTestFile("doc.pdf", "application/pdf", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid file type");
  });

  it("returns 400 for file exceeding 5MB", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const file = createTestFile("big.jpg", "image/jpeg", 6 * 1024 * 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("5MB");
  });

  it("uploads photo and returns avatarUrl on success", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://storage.example.com/photos/user-1.jpg" },
    });
    mockServiceFrom.mockReturnValue({
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

    const file = createTestFile("photo.jpg", "image/jpeg", 2048);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.avatarUrl).toBe("https://storage.example.com/photos/user-1.jpg");

    expect(mockUpload).toHaveBeenCalledWith("user-1.jpg", expect.anything(), { upsert: true });
  });

  it("accepts WebP files", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://storage.example.com/photos/user-1.webp" },
    });
    mockServiceFrom.mockReturnValue({
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

    const file = createTestFile("photo.webp", "image/webp", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);
  });

  it("returns 500 when storage upload fails", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockUpload.mockResolvedValue({ error: new Error("Storage bucket not found") });

    const file = createTestFile("photo.png", "image/png", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Storage bucket not found");
  });
});

describe("DELETE /api/member/profile/photo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(401);
  });

  it("removes photo and clears profile_photo_path", async () => {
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
                data: { profile_photo_path: "https://storage.example.com/storage/v1/object/public/photos/user-1.jpg" },
                error: null,
              };
            }
            return { data: null, error: null };
          },
        }),
      }),
      update: () => ({
        eq: () => ({ error: null }),
      }),
    }));

    mockRemove.mockResolvedValue({ error: null });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);

    expect(mockRemove).toHaveBeenCalledWith(["user-1.jpg"]);
  });

  it("succeeds even if no photo exists", async () => {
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
          single: () => ({ data: { profile_photo_path: null }, error: null }),
        }),
      }),
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);
    expect(mockRemove).not.toHaveBeenCalled();
  });
});
