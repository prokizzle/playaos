import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));

const mockCreateSignedUploadUrl = vi.fn();
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  createSignedUploadUrl: (...args: unknown[]) => mockCreateSignedUploadUrl(...args),
}));

import { auth } from "@clerk/nextjs/server";

import { POST } from "./route";

function makeRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/storage/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/storage/upload-url", () => {
  it("returns 401 when auth() yields no userId", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({ error: "Unauthorized" });
  });

  it("returns 400 for invalid schema (wrong bucket name)", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);

    const res = await POST(
      makeRequest({ bucket: "invalid-bucket", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<
        typeof POST
      >[0],
    );

    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid schema (missing filename)", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);

    const res = await POST(makeRequest({ bucket: "photos", contentType: "image/jpeg" }) as Parameters<typeof POST>[0]);

    expect(res.status).toBe(400);
  });

  it("sanitizes filename: strips ../ and replaces unsafe chars with _", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);
    mockCreateSignedUploadUrl.mockResolvedValueOnce({
      signedUrl: "https://example.supabase.co/upload-url",
      path: "user-1/file.jpg",
      token: "token-abc",
    });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "../../../etc/passwd", contentType: "image/jpeg" }) as Parameters<
        typeof POST
      >[0],
    );

    expect(res.status).toBe(200);
    // After stripping ../ → "etc/passwd", folder prefix "etc/" preserved, basename "passwd" clean
    const body = await res.json();
    expect(body.key).toMatch(/^user-1\/etc\/\d+-passwd$/);
  });

  it("sanitizes filename: strips leading slashes", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);
    mockCreateSignedUploadUrl.mockResolvedValueOnce({
      signedUrl: "https://example.supabase.co/upload-url",
      path: "user-1/file.jpg",
      token: "token-abc",
    });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "/leading-slash.jpg", contentType: "image/jpeg" }) as Parameters<
        typeof POST
      >[0],
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.key).toMatch(/^user-1\/\d+-leading-slash\.jpg$/);
  });

  it("preserves folder prefix in filename", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);
    mockCreateSignedUploadUrl.mockResolvedValueOnce({
      signedUrl: "https://example.supabase.co/upload-url",
      path: "user-1/2026/waiver.pdf",
      token: "token-abc",
    });

    const res = await POST(
      makeRequest({ bucket: "documents", filename: "2026/waiver.pdf", contentType: "application/pdf" }) as Parameters<
        typeof POST
      >[0],
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    // Folder prefix "2026/" preserved, basename "waiver.pdf" clean
    expect(body.key).toMatch(/^user-1\/2026\/\d+-waiver\.pdf$/);
  });

  it("returns 400 when sanitized filename becomes empty", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-1" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);

    // A filename that becomes empty after sanitization (only dots and slashes)
    const res = await POST(
      makeRequest({ bucket: "photos", filename: "../", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: "Invalid filename" });
  });

  it("happy path: returns { url, key, token } with properly constructed key", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "user-42" } as ReturnType<typeof auth> extends Promise<infer T>
      ? T
      : never);
    mockCreateSignedUploadUrl.mockResolvedValueOnce({
      signedUrl: "https://example.supabase.co/upload-url",
      path: "user-42/12345-photo.jpg",
      token: "token-xyz",
    });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "photo.jpg", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toBe("https://example.supabase.co/upload-url");
    expect(body.token).toBe("token-xyz");
    // key = userId/timestamp-sanitizedFilename
    expect(body.key).toMatch(/^user-42\/\d+-photo\.jpg$/);
    expect(mockCreateSignedUploadUrl).toHaveBeenCalledWith("photos", body.key);
  });
});
