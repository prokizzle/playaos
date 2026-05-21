import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUpload = vi.fn();
const mockRemove = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockCreateSignedUrl = vi.fn();
const mockCreateSignedUploadUrl = vi.fn();

const mockFrom = vi.fn(() => ({
  upload: mockUpload,
  remove: mockRemove,
  getPublicUrl: mockGetPublicUrl,
  createSignedUrl: mockCreateSignedUrl,
  createSignedUploadUrl: mockCreateSignedUploadUrl,
}));

vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(() => ({
    storage: { from: mockFrom },
  })),
}));

import {
  createSignedUploadUrl,
  deleteFile,
  extractStorageKey,
  getPublicUrl,
  getSignedDownloadUrl,
  getTransformedUrl,
  uploadFile,
} from "./client";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("uploadFile", () => {
  it("calls .from(bucket).upload with correct args and returns { path }", async () => {
    mockUpload.mockResolvedValueOnce({ data: { path: "photos/user-1/image.jpg" }, error: null });

    const file = new File(["data"], "image.jpg", { type: "image/jpeg" });
    const result = await uploadFile("photos", "user-1/image.jpg", file, "image/jpeg");

    expect(mockFrom).toHaveBeenCalledWith("photos");
    expect(mockUpload).toHaveBeenCalledWith("user-1/image.jpg", file, { contentType: "image/jpeg", upsert: true });
    expect(result).toEqual({ path: "photos/user-1/image.jpg" });
  });

  it("throws when storage returns an error", async () => {
    mockUpload.mockResolvedValueOnce({ data: null, error: { message: "Bucket not found" } });

    await expect(uploadFile("photos", "test.jpg", new ArrayBuffer(0), "image/jpeg")).rejects.toThrow(
      "Storage upload failed: Bucket not found",
    );
  });
});

describe("deleteFile", () => {
  it("calls .from(bucket).remove([path])", async () => {
    mockRemove.mockResolvedValueOnce({ error: null });

    await deleteFile("documents", "user-1/doc.pdf");

    expect(mockFrom).toHaveBeenCalledWith("documents");
    expect(mockRemove).toHaveBeenCalledWith(["user-1/doc.pdf"]);
  });

  it("throws when storage returns an error", async () => {
    mockRemove.mockResolvedValueOnce({ error: { message: "File not found" } });

    await expect(deleteFile("documents", "missing.pdf")).rejects.toThrow("Storage delete failed: File not found");
  });
});

describe("getPublicUrl", () => {
  it("calls .from(bucket).getPublicUrl(path) and returns URL string", () => {
    mockGetPublicUrl.mockReturnValueOnce({
      data: { publicUrl: "https://example.supabase.co/storage/v1/object/public/photos/test.jpg" },
    });

    const url = getPublicUrl("photos", "test.jpg");

    expect(mockFrom).toHaveBeenCalledWith("photos");
    expect(mockGetPublicUrl).toHaveBeenCalledWith("test.jpg");
    expect(url).toBe("https://example.supabase.co/storage/v1/object/public/photos/test.jpg");
  });

  it("throws when publicUrl is falsy", () => {
    mockGetPublicUrl.mockReturnValueOnce({ data: { publicUrl: "" } });

    expect(() => getPublicUrl("photos", "test.jpg")).toThrow("Failed to generate public URL for photos/test.jpg");
  });
});

describe("getSignedDownloadUrl", () => {
  it("calls .from(bucket).createSignedUrl(path, expiresIn) and returns signedUrl", async () => {
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/signed-url" },
      error: null,
    });

    const url = await getSignedDownloadUrl("documents", "user-1/doc.pdf", 7200);

    expect(mockFrom).toHaveBeenCalledWith("documents");
    expect(mockCreateSignedUrl).toHaveBeenCalledWith("user-1/doc.pdf", 7200);
    expect(url).toBe("https://example.supabase.co/signed-url");
  });

  it("defaults expiresIn to 3600", async () => {
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/signed-url" },
      error: null,
    });

    await getSignedDownloadUrl("documents", "user-1/doc.pdf");

    expect(mockCreateSignedUrl).toHaveBeenCalledWith("user-1/doc.pdf", 3600);
  });

  it("throws when storage returns an error", async () => {
    mockCreateSignedUrl.mockResolvedValueOnce({ data: null, error: { message: "Expired" } });

    await expect(getSignedDownloadUrl("documents", "doc.pdf")).rejects.toThrow("Signed URL creation failed: Expired");
  });
});

describe("getTransformedUrl", () => {
  it("calls .from(bucket).getPublicUrl(path, { transform: options }) and returns URL", () => {
    mockGetPublicUrl.mockReturnValueOnce({
      data: { publicUrl: "https://example.supabase.co/storage/v1/object/public/photos/test.jpg?width=200" },
    });

    const url = getTransformedUrl("photos", "test.jpg", { width: 200, height: 100 });

    expect(mockFrom).toHaveBeenCalledWith("photos");
    expect(mockGetPublicUrl).toHaveBeenCalledWith("test.jpg", { transform: { width: 200, height: 100 } });
    expect(url).toBe("https://example.supabase.co/storage/v1/object/public/photos/test.jpg?width=200");
  });
});

describe("createSignedUploadUrl", () => {
  it("calls .from(bucket).createSignedUploadUrl(path) and returns { signedUrl, path, token }", async () => {
    const mockData = {
      signedUrl: "https://example.supabase.co/upload-url",
      path: "user-1/file.jpg",
      token: "upload-token-abc",
    };
    mockCreateSignedUploadUrl.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await createSignedUploadUrl("photos", "user-1/file.jpg");

    expect(mockFrom).toHaveBeenCalledWith("photos");
    expect(mockCreateSignedUploadUrl).toHaveBeenCalledWith("user-1/file.jpg");
    expect(result).toEqual(mockData);
  });

  it("throws when storage returns an error", async () => {
    mockCreateSignedUploadUrl.mockResolvedValueOnce({ data: null, error: { message: "Permission denied" } });

    await expect(createSignedUploadUrl("photos", "test.jpg")).rejects.toThrow(
      "Signed upload URL creation failed: Permission denied",
    );
  });
});

describe("extractStorageKey", () => {
  it("returns key from valid Supabase URL", () => {
    const url = "https://abc.supabase.co/storage/v1/object/public/photos/user-1/avatar.jpg";
    const key = extractStorageKey(url, "photos");
    expect(key).toBe("user-1/avatar.jpg");
  });

  it("returns null for non-Supabase URL", () => {
    const key = extractStorageKey("https://example.com/some/path.jpg", "photos");
    expect(key).toBeNull();
  });

  it("returns null for malformed URL", () => {
    const key = extractStorageKey("not-a-url", "photos");
    expect(key).toBeNull();
  });
});
