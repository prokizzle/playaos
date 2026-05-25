import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateSignedUploadUrl, mockGetUser } = vi.hoisted(() => ({
  mockCreateSignedUploadUrl: vi.fn(),
  mockGetUser: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@playa-os/portal-infra/storage/client", () => ({
  createSignedUploadUrl: (...args: unknown[]) => mockCreateSignedUploadUrl(...args),
}));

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
  it("returns 401 when Supabase auth yields no user", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 for missing Supabase sessions", async () => {
    const error = new Error("Auth session missing");
    error.name = "AuthSessionMissingError";
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({ error: "Unauthorized" });
  });

  it("returns 500 for unexpected Supabase auth errors", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("Supabase unavailable") });

    const res = await POST(
      makeRequest({ bucket: "photos", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ error: "Failed to authenticate" });
  });

  it("returns 400 for invalid schema (wrong bucket name)", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });

    const res = await POST(
      makeRequest({ bucket: "invalid-bucket", filename: "test.jpg", contentType: "image/jpeg" }) as Parameters<
        typeof POST
      >[0],
    );

    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid schema (missing filename)", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });

    const res = await POST(makeRequest({ bucket: "photos", contentType: "image/jpeg" }) as Parameters<typeof POST>[0]);

    expect(res.status).toBe(400);
  });

  it("sanitizes filename: strips ../ and replaces unsafe chars with _", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });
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
    expect(body.key).toMatch(/^user-1\/etc\/\d+-[0-9a-f-]+-passwd$/);
  });

  it("sanitizes filename: strips leading slashes", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });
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
    expect(body.key).toMatch(/^user-1\/\d+-[0-9a-f-]+-leading-slash\.jpg$/);
  });

  it("preserves folder prefix in filename", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });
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
    expect(body.key).toMatch(/^user-1\/2026\/\d+-[0-9a-f-]+-waiver\.pdf$/);
  });

  it("returns 400 when sanitized filename becomes empty", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });

    // A filename that becomes empty after sanitization (only dots and slashes)
    const res = await POST(
      makeRequest({ bucket: "photos", filename: "../", contentType: "image/jpeg" }) as Parameters<typeof POST>[0],
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: "Invalid filename" });
  });

  it("happy path: returns { url, key, token } with properly constructed key", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-42" } }, error: null });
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
    // key = userId/timestamp-randomId-sanitizedFilename
    expect(body.key).toMatch(/^user-42\/\d+-[0-9a-f-]+-photo\.jpg$/);
    expect(mockCreateSignedUploadUrl).toHaveBeenCalledWith("photos", body.key);
  });
});
