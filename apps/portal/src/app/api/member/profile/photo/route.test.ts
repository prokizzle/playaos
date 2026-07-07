// @vitest-environment node
import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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
  addBreadcrumb: vi.fn(),
}));

const mockUploadFile = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockDeleteFile = vi.fn();

vi.mock("@playa-os/portal-infra/storage/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-infra/storage/client")>();
  return {
    ...actual,
    uploadFile: (...args: unknown[]) => mockUploadFile(...args),
    getPublicUrl: (...args: unknown[]) => mockGetPublicUrl(...args),
    deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
  };
});

const mockFindFirstProfile = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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

function setupUpdateMock() {
  const whereMock = vi.fn().mockResolvedValue(undefined);
  const setMock = vi.fn(() => ({ where: whereMock }));
  mockUpdateChain.mockReturnValue({ set: setMock });
  return setMock;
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
    mockMemberAuth();

    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("No file provided");
  });

  it("returns 400 for invalid file type", async () => {
    mockMemberAuth();

    const file = createTestFile("doc.pdf", "application/pdf", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid file type");
  });

  it("returns 400 for file exceeding 5MB", async () => {
    mockMemberAuth();

    const file = createTestFile("big.jpg", "image/jpeg", 6 * 1024 * 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("5MB");
  });

  it("uploads photo and returns avatarUrl on success", async () => {
    mockMemberAuth();
    setupUpdateMock();
    mockFindFirstProfile.mockResolvedValue(null);

    mockUploadFile.mockResolvedValue({ path: "user-1.jpg" });
    mockGetPublicUrl.mockReturnValue("https://storage.example.com/photos/user-1.jpg");

    const file = createTestFile("photo.jpg", "image/jpeg", 2048);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.avatarUrl).toBe("https://storage.example.com/photos/user-1.jpg");

    expect(mockUploadFile).toHaveBeenCalledWith("photos", "user-1.jpg", expect.any(File), "image/jpeg");
    expect(mockGetPublicUrl).toHaveBeenCalledWith("photos", "user-1.jpg");
  });

  it("accepts WebP files", async () => {
    mockMemberAuth();
    setupUpdateMock();
    mockFindFirstProfile.mockResolvedValue(null);

    mockUploadFile.mockResolvedValue({ path: "user-1.webp" });
    mockGetPublicUrl.mockReturnValue("https://storage.example.com/photos/user-1.webp");

    const file = createTestFile("photo.webp", "image/webp", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);
  });

  it("returns 500 when storage upload fails", async () => {
    mockMemberAuth();
    mockFindFirstProfile.mockResolvedValue(null);

    mockUploadFile.mockRejectedValue(new Error("Storage upload failed: bucket not found"));

    const file = createTestFile("photo.png", "image/png", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Storage upload failed");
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
    mockMemberAuth();
    setupUpdateMock();

    mockFindFirstProfile.mockResolvedValue({
      profilePhotoPath: "https://example.supabase.co/storage/v1/object/public/photos/user-1.jpg",
    });
    mockDeleteFile.mockResolvedValue(undefined);

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);

    expect(mockDeleteFile).toHaveBeenCalledWith("photos", "user-1.jpg");
  });

  it("succeeds even if no photo exists", async () => {
    mockMemberAuth();
    setupUpdateMock();

    mockFindFirstProfile.mockResolvedValue({ profilePhotoPath: null });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("succeeds when profile not found at all", async () => {
    mockMemberAuth();
    setupUpdateMock();

    mockFindFirstProfile.mockResolvedValue(null);

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("skips delete when URL does not contain Supabase storage path", async () => {
    mockMemberAuth();
    setupUpdateMock();

    mockFindFirstProfile.mockResolvedValue({
      profilePhotoPath: "https://cdn.example.com/user-1.jpg",
    });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("returns 401 when user is null and error is null (DELETE)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 with Error message when DELETE throws Error", async () => {
    mockMemberAuth();
    mockFindFirstProfile.mockRejectedValue(new Error("DB connection lost"));

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection lost");
  });

  it("returns 500 with default message when DELETE throws non-Error", async () => {
    mockMemberAuth();
    mockFindFirstProfile.mockRejectedValue("string error");

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete photo");
  });
});

describe("POST /api/member/profile/photo - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when user is null and error is null (POST)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });

    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 with default message when POST throws non-Error", async () => {
    mockMemberAuth();
    mockFindFirstProfile.mockResolvedValue(null);
    // Create a valid file that will pass validation
    const file = createTestFile("photo.jpg", "image/jpeg", 1024);
    mockUploadFile.mockRejectedValue("non-error-value");

    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to upload photo");
  });

  it("returns 400 for zero-byte file", async () => {
    mockMemberAuth();
    const file = createTestFile("empty.jpg", "image/jpeg", 0);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("No file provided");
  });

  it("uses correct extension for PNG files", async () => {
    mockMemberAuth();
    setupUpdateMock();
    mockFindFirstProfile.mockResolvedValue(null);

    mockUploadFile.mockResolvedValue({ path: "user-1.png" });
    mockGetPublicUrl.mockReturnValue("https://storage.example.com/photos/user-1.png");

    const file = createTestFile("photo.png", "image/png", 1024);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);
    expect(mockUploadFile).toHaveBeenCalledWith("photos", "user-1.png", expect.any(File), "image/png");
  });
});
