// @vitest-environment node
import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

const mockUploadFile = vi.fn();
const mockDeleteFile = vi.fn();
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

const mockSetProfilePhoto = vi.fn();
const mockDeleteProfilePhoto = vi.fn();
vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  setProfilePhoto: (...args: unknown[]) => mockSetProfilePhoto(...args),
  deleteProfilePhoto: (...args: unknown[]) => mockDeleteProfilePhoto(...args),
}));

const mockGetAuthenticatedUser = vi.fn();
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthenticatedUser(...args),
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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const { POST, DELETE } = await import("./route");

function createTestFile(name: string, type: string, sizeBytes: number): File {
  return new File([new ArrayBuffer(sizeBytes)], name, { type });
}

function mockMemberAuth(user: { id: string; orgId: string } = { id: "user-1", orgId: "org-1" }) {
  mockGetAuthenticatedUser.mockResolvedValue({ user, error: null, status: 200 });
}

function makeUploadRequest(file?: File, original?: File): NextRequest {
  const formData = new FormData();
  if (file) formData.append("photo", file);
  if (original) formData.append("originalPhoto", original);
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

beforeEach(() => {
  vi.clearAllMocks();
  mockMemberAuth();
  mockUploadFile.mockResolvedValue({ path: "user-1/x.jpg" });
  mockDeleteFile.mockResolvedValue(undefined);
  mockSetProfilePhoto.mockResolvedValue({ ok: true, value: { avatarUrl: "https://cdn/photos/user-1/x.jpg" } });
  mockDeleteProfilePhoto.mockResolvedValue({ ok: true, value: { success: true } });
});

describe("POST /api/member/profile/photo", () => {
  it("returns 401 when not authenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue({ user: null, error: "Unauthorized", status: 401 });
    const res = await POST(makeUploadRequest(createTestFile("photo.jpg", "image/jpeg", 10)));
    expect(res.status).toBe(401);
  });

  it("returns 400 when no file is provided", async () => {
    const res = await POST(makeUploadRequest());
    expect(res.status).toBe(400);
  });

  it("returns 400 for an unsupported type", async () => {
    const res = await POST(makeUploadRequest(createTestFile("photo.gif", "image/gif", 10)));
    expect(res.status).toBe(400);
  });

  it("returns 400 for a file over 5MB", async () => {
    const res = await POST(makeUploadRequest(createTestFile("big.jpg", "image/jpeg", 6 * 1024 * 1024)));
    expect(res.status).toBe(400);
  });

  it("returns 400 for a zero-byte file", async () => {
    const res = await POST(makeUploadRequest(createTestFile("empty.jpg", "image/jpeg", 0)));
    expect(res.status).toBe(400);
  });

  it("uploads to a unique member key and returns the avatar URL", async () => {
    const res = await POST(makeUploadRequest(createTestFile("photo.jpg", "image/jpeg", 2048)));
    expect(res.status).toBe(200);

    const keyMatcher = /^user-1\/[0-9a-f-]+\.jpg$/;
    expect(mockUploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(keyMatcher),
      expect.any(File),
      "image/jpeg",
    );
    expect(mockSetProfilePhoto).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "user-1", key: expect.stringMatching(keyMatcher) }),
    );
    expect((await res.json()).avatarUrl).toBe("https://cdn/photos/user-1/x.jpg");
  });

  it("uploads an optional original under the authenticated member and passes both keys", async () => {
    const res = await POST(
      makeUploadRequest(
        createTestFile("avatar.jpg", "image/jpeg", 10),
        createTestFile("original.png", "image/png", 6 * 1024 * 1024),
      ),
    );
    expect(res.status).toBe(200);
    expect(mockUploadFile).toHaveBeenCalledTimes(2);
    expect(mockSetProfilePhoto).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        profileId: "user-1",
        originalKey: expect.stringMatching(/^user-1\/original-[0-9a-f-]+\.png$/),
      }),
    );
  });

  it.each([
    ["image/gif", 10],
    ["image/jpeg", 16 * 1024 * 1024],
    ["image/jpeg", 0],
  ])("rejects an invalid original before uploading either object (%s, %s)", async (type, size) => {
    const res = await POST(
      makeUploadRequest(createTestFile("avatar.jpg", "image/jpeg", 10), createTestFile("original", type, size)),
    );
    expect(res.status).toBe(400);
    expect(mockUploadFile).not.toHaveBeenCalled();
  });

  it("cleans both unreferenced objects after a failed profile update", async () => {
    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "not_found", error: "missing" });
    await POST(
      makeUploadRequest(
        createTestFile("avatar.jpg", "image/jpeg", 10),
        createTestFile("original.jpg", "image/jpeg", 10),
      ),
    );
    expect(mockDeleteFile).toHaveBeenCalledTimes(2);
  });

  it("derives the extension from the MIME type (webp / png)", async () => {
    await POST(makeUploadRequest(createTestFile("photo.webp", "image/webp", 100)));
    await POST(makeUploadRequest(createTestFile("photo.png", "image/png", 100)));

    expect(mockUploadFile.mock.calls[0][1]).toMatch(/^user-1\/[0-9a-f-]+\.webp$/);
    expect(mockUploadFile.mock.calls[1][1]).toMatch(/^user-1\/[0-9a-f-]+\.png$/);
  });

  it("returns 500 when the upload fails", async () => {
    mockUploadFile.mockRejectedValue(new Error("Storage upload failed"));
    const res = await POST(makeUploadRequest(createTestFile("photo.jpg", "image/jpeg", 100)));
    expect(res.status).toBe(500);
  });

  it("maps setProfilePhoto failures to status codes", async () => {
    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "validation", error: "bad key" });
    expect((await POST(makeUploadRequest(createTestFile("p.jpg", "image/jpeg", 10)))).status).toBe(400);

    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "not_found", error: "missing" });
    expect((await POST(makeUploadRequest(createTestFile("p.jpg", "image/jpeg", 10)))).status).toBe(404);

    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "internal", error: "boom" });
    expect((await POST(makeUploadRequest(createTestFile("p.jpg", "image/jpeg", 10)))).status).toBe(500);
  });

  it("cleans up the just-uploaded object when setProfilePhoto fails", async () => {
    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "internal", error: "boom" });

    await POST(makeUploadRequest(createTestFile("p.jpg", "image/jpeg", 10)));

    const uploadedKey = mockUploadFile.mock.calls[0][1];
    expect(mockDeleteFile).toHaveBeenCalledWith("photos", uploadedKey);
  });
});

describe("DELETE /api/member/profile/photo", () => {
  it("returns 401 when not authenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue({ user: null, error: "Unauthorized", status: 401 });
    expect((await DELETE(makeDeleteRequest())).status).toBe(401);
  });

  it("clears the photo", async () => {
    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);
    expect(mockDeleteProfilePhoto).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "user-1" }),
    );
  });

  it("returns 404 when the member profile is missing", async () => {
    mockDeleteProfilePhoto.mockResolvedValue({ ok: false, code: "not_found", error: "Member not found" });
    expect((await DELETE(makeDeleteRequest())).status).toBe(404);
  });

  it("returns 500 on an internal failure", async () => {
    mockDeleteProfilePhoto.mockResolvedValue({ ok: false, code: "internal", error: "boom" });
    expect((await DELETE(makeDeleteRequest())).status).toBe(500);
  });

  it("returns 500 when the delete throws", async () => {
    mockDeleteProfilePhoto.mockRejectedValue(new Error("DB connection lost"));
    expect((await DELETE(makeDeleteRequest())).status).toBe(500);
  });
});
