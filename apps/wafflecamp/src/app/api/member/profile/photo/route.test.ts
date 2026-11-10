import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

import { File } from "node:buffer";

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

function makeUploadRequest(file?: File, originalPhoto?: File): NextRequest {
  return {
    headers: new Headers({ Authorization: "Bearer test-token" }),
    formData: vi.fn().mockResolvedValue({
      get: vi.fn((name: string) => {
        if (name === "photo") return file;
        if (name === "originalPhoto") return originalPhoto;
        return null;
      }),
    }),
  } as unknown as NextRequest;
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
    expect(body.avatarUrl).toBe("http://localhost:54321/photos/user-1.jpg");

    expect(mockUpload).toHaveBeenCalledWith("user-1.jpg", expect.anything(), { upsert: true });
  });

  it("uploads original alongside cropped when originalPhoto is provided", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl
      .mockReturnValueOnce({ data: { publicUrl: "https://storage.example.com/photos/user-1.jpg" } })
      .mockReturnValueOnce({ data: { publicUrl: "https://storage.example.com/photos/user-1/original.png" } });

    const updateMock = vi.fn(() => ({ eq: () => ({ error: null }) }));
    mockServiceFrom.mockReturnValue({ update: updateMock });

    const cropped = createTestFile("avatar.jpg", "image/jpeg", 2048);
    const original = createTestFile("IMG.png", "image/png", 4 * 1024 * 1024);

    const res = await POST(makeUploadRequest(cropped, original));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.avatarUrl).toContain("/photos/user-1.jpg");
    expect(body.originalUrl).toContain("/photos/user-1/original.png");

    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(mockUpload).toHaveBeenNthCalledWith(1, "user-1.jpg", expect.anything(), { upsert: true });
    expect(mockUpload).toHaveBeenNthCalledWith(2, "user-1/original.png", expect.anything(), { upsert: true });
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        profile_photo_path: expect.stringContaining("/photos/user-1.jpg"),
        profile_photo_original_path: expect.stringContaining("/photos/user-1/original.png"),
      }),
    );
  });

  it("clears stale profile_photo_original_path when original upload fails", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    // Cropped upload succeeds, original upload fails — must not leave a stale
    // pointer to a previous-upload original on the profile row.
    mockUpload
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: new Error("Original upload failed") });
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://storage.example.com/photos/user-1.jpg" },
    });

    const updateMock = vi.fn(() => ({ eq: () => ({ error: null }) }));
    mockServiceFrom.mockReturnValue({ update: updateMock });

    const cropped = createTestFile("avatar.jpg", "image/jpeg", 2048);
    const original = createTestFile("IMG.png", "image/png", 4 * 1024 * 1024);

    const res = await POST(makeUploadRequest(cropped, original));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.originalUrl).toBeNull();

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        profile_photo_path: expect.stringContaining("/photos/user-1.jpg"),
        profile_photo_original_path: null,
      }),
    );
  });

  it("does not touch profile_photo_original_path when no original was submitted", async () => {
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

    const updateMock = vi.fn((_payload: Record<string, unknown>) => ({ eq: () => ({ error: null }) }));
    mockServiceFrom.mockReturnValue({ update: updateMock });

    const cropped = createTestFile("avatar.jpg", "image/jpeg", 2048);

    const res = await POST(makeUploadRequest(cropped));
    expect(res.status).toBe(200);

    // When no original was submitted, leave any existing original_path alone.
    const updatePayload = updateMock.mock.calls[0][0];
    expect(updatePayload).not.toHaveProperty("profile_photo_original_path");
  });

  it("rejects originalPhoto larger than 15MB", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const cropped = createTestFile("avatar.jpg", "image/jpeg", 1024);
    const original = createTestFile("huge.jpg", "image/jpeg", 16 * 1024 * 1024);

    const res = await POST(makeUploadRequest(cropped, original));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Original file size exceeds 15MB limit");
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

  // --- Branch coverage: line 21 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 21 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 28 `typeof file === "string"` true branch ---
  it("returns 400 when photo field is a plain string (line 28 typeof branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const formData = new FormData();
    formData.append("photo", "not-a-file"); // string value, not a File
    const request = new Request("http://localhost/api/member/profile/photo", {
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
      body: formData,
    }) as unknown as NextRequest;

    const res = await POST(request);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("No file provided");
  });

  // --- Branch coverage: line 28 `file.size === 0` true branch ---
  it("returns 400 when photo file has zero size (line 28 size=0 branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });

    const file = createTestFile("empty.jpg", "image/jpeg", 0);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("No file provided");
  });

  // --- Branch coverage: line 65 `if (updateError)` true branch ---
  it("returns 500 when profile update fails after upload (line 65 true branch)", async () => {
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
        eq: () => ({ error: new Error("Update failed") }),
      }),
    });

    const file = createTestFile("photo.jpg", "image/jpeg", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Update failed");
  });

  // --- Branch coverage: line 72 `err instanceof Error` false branch ---
  it("returns 'Failed to upload photo' when non-Error is thrown (line 72 false branch)", async () => {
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
        eq: () => ({ error: { code: "23505", message: "duplicate" } }), // plain object, not Error
      }),
    });

    const file = createTestFile("photo.jpg", "image/jpeg", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to upload photo" });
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

  it("removes both cropped and original storage objects when both paths exist", async () => {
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
            data: {
              profile_photo_path: "https://storage.example.com/storage/v1/object/public/photos/user-1.jpg",
              profile_photo_original_path:
                "https://storage.example.com/storage/v1/object/public/photos/user-1/original.png",
            },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

    mockRemove.mockResolvedValue({ error: null });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);

    expect(mockRemove).toHaveBeenCalledTimes(1);
    const removedPaths = mockRemove.mock.calls[0][0] as string[];
    expect(removedPaths).toEqual(expect.arrayContaining(["user-1.jpg", "user-1/original.png"]));
    expect(removedPaths).toHaveLength(2);
  });

  it("handles bucket-relative path values via shared getPhotoStoragePath", async () => {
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
            data: {
              // Bucket-relative (no URL scheme) — must still be removed
              profile_photo_path: "user-1.jpg",
              profile_photo_original_path: "user-1/original.png",
            },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

    mockRemove.mockResolvedValue({ error: null });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);

    expect(mockRemove).toHaveBeenCalledTimes(1);
    const removedPaths = mockRemove.mock.calls[0][0] as string[];
    expect(removedPaths).toEqual(expect.arrayContaining(["user-1.jpg", "user-1/original.png"]));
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

  // --- Branch coverage: line 85 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 85 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 104 `if (fileName)` false branch (trailing slash → empty filename) ---
  it("skips file removal when URL pathname has no filename (line 104 false branch)", async () => {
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
            data: { profile_photo_path: "https://storage.example.com/photos/" }, // trailing slash → empty filename
            error: null,
          }),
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

  // --- Branch coverage: line 115 `if (updateError)` true branch ---
  it("returns 500 when profile update fails during DELETE (line 115 true branch)", async () => {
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
        eq: () => ({ error: new Error("Update constraint error") }),
      }),
    });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Update constraint error");
  });

  // --- Branch coverage: line 122 `err instanceof Error` false branch ---
  it("returns 'Failed to delete photo' when non-Error is thrown (line 122 false branch)", async () => {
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
        eq: () => ({ error: { code: "23505" } }), // plain object, not Error
      }),
    });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to delete photo" });
  });
});
