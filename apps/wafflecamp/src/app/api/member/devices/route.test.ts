import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockFrom = vi.fn();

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

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockFrom }),
}));
vi.mock("@/lib/playaos", async () => {
  const { buildDevicesDomain } = await import("@/lib/playaos/domains/devices");
  return {
    getPlayaos: () => ({
      devices: buildDevicesDomain(() => {
        throw new Error("REST not expected");
      }, "legacy"),
    }),
  };
});

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST, DELETE } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function makeDeleteRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/devices", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth(userId = "user-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: userId } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: mockFrom } as any,
    error: null,
  });
}

// =============================================================================
// GET /api/member/devices
// =============================================================================

describe("GET /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  // --- Branch coverage: `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (GET || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: `tokens || []` right side (null tokens data) ---
  it("returns empty devices array when tokens is null (tokens || [] branch)", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({ data: null, error: null }),
          }),
        }),
      }),
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.devices).toEqual([]);
  });

  // --- Branch coverage: `if (queryError) throw queryError` true branch ---
  it("returns 500 when GET query resolves with error (queryError branch)", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({ data: null, error: { message: "DB error" } }),
          }),
        }),
      }),
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch devices" });
  });

  it("returns registered devices", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              data: [
                {
                  id: "dev-1",
                  token: "abc123",
                  platform: "ios",
                  environment: "production",
                  is_active: true,
                  created_at: "2026-02-08T10:00:00Z",
                  updated_at: "2026-02-08T10:00:00Z",
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.devices).toHaveLength(1);
    expect(body.devices[0].token).toBe("abc123");
    expect(body.devices[0].platform).toBe("ios");
    expect(body.devices[0].isActive).toBe(true);
  });
});

// =============================================================================
// POST /api/member/devices
// =============================================================================

describe("POST /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ token: "abc", platform: "ios" }));
    expect(res.status).toBe(401);
  });

  // --- Branch coverage: `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (POST || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ token: "abc", platform: "ios" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: `if (upsertError) throw upsertError` true branch ---
  it("returns 500 when upsert resolves with error object (upsertError branch)", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      upsert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { message: "Conflict" } }),
        }),
      }),
    });
    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(500);
  });

  it("returns 400 for missing token", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ platform: "ios" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid platform", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ token: "abc", platform: "windows" }));
    expect(res.status).toBe(400);
  });

  it("registers device token", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      upsert: () => ({
        select: () => ({
          single: () => ({
            data: { id: "dev-new" },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("dev-new");
    expect(body.registered).toBe(true);
  });

  it("returns 500 with Error message when upsert throws", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      upsert: () => {
        throw new Error("Upsert failed");
      },
    });
    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Upsert failed");
  });

  it("returns generic message when upsert throws non-Error", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      upsert: () => {
        // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
        throw "string error" as any;
      },
    });
    const res = await POST(makePostRequest({ token: "abc123token", platform: "ios" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to register device");
  });

  it("registers android device with sandbox environment", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      upsert: () => ({
        select: () => ({
          single: () => ({
            data: { id: "dev-android" },
            error: null,
          }),
        }),
      }),
    });

    const res = await POST(makePostRequest({ token: "android-token", platform: "android", environment: "sandbox" }));
    expect(res.status).toBe(201);
  });
});

// =============================================================================
// DELETE /api/member/devices
// =============================================================================

describe("DELETE /api/member/devices", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await DELETE(makeDeleteRequest({ token: "abc" }));
    expect(res.status).toBe(401);
  });

  // --- Branch coverage: `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (DELETE || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await DELETE(makeDeleteRequest({ token: "abc" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: `if (updateError) throw updateError` true branch ---
  it("returns 500 when update resolves with error object (updateError branch)", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      update: () => ({
        eq: () => ({
          eq: () => ({ error: { message: "Constraint violation" } }),
        }),
      }),
    });
    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(500);
  });

  it("returns 400 for missing token", async () => {
    mockAuth();
    const res = await DELETE(makeDeleteRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 500 with Error message when update throws", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      update: () => {
        throw new Error("Update failed");
      },
    });
    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Update failed");
  });

  it("returns generic message when update throws non-Error", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      update: () => {
        // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
        throw "string error" as any;
      },
    });
    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to unregister device");
  });

  it("unregisters device token", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      update: () => ({
        eq: () => ({
          eq: () => ({ error: null }),
        }),
      }),
    });

    const res = await DELETE(makeDeleteRequest({ token: "abc123token" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unregistered).toBe(true);
  });
});
